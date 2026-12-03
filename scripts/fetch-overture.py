#!/usr/bin/env python3
"""Harvest US bookstores from Overture Maps Places.

Overture publishes the places theme as public GeoParquet on S3, released roughly
monthly. This reads it with DuckDB, keeps records whose taxonomy contains
`bookstore`, filters out permanently closed and low-confidence entries, assigns a
state (address region first, point-in-polygon fallback) and writes one compact
JSON file per state under data/overture-us/.

Data licences differ per source record: CDLA-Permissive-2.0 for Meta/Microsoft,
Apache-2.0 for Foursquare, CC0 for some others. The dataset-level licences are
recorded in the coverage report; the compact per-state output does not repeat
a per-record licence it cannot verify from the lean export.

    python3 scripts/fetch-overture.py --count
    python3 scripts/fetch-overture.py
    python3 scripts/fetch-overture.py --min-confidence=0.5
    python3 scripts/fetch-overture.py --release=2026-10-21.0
    python3 scripts/fetch-overture.py --export-lite=/tmp/overture-lite.parquet
    python3 scripts/fetch-overture.py --from-parquet=/tmp/overture-lite.parquet

Needs: duckdb (with httpfs/spatial extensions) and pyarrow. The release is
pinned; pass --release to move to a newer Overture release.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent.parent
SHAPES_PATH = ROOT / "data" / "us-states.geojson"
DEFAULT_OUT = ROOT / "data" / "overture-us"
DEFAULT_RELEASE = "2026-11-18.0"
S3_GLOB = (
    "s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*.parquet"
)

# Natural Earth/Census spellings used in the state geometry file.
TERRITORY_CODES = {
    "guam": "GU",
    "american samoa": "AS",
    "virgin islands": "VI",
    "united states virgin islands": "VI",
    "northern mariana islands": "MP",
    "commonwealth of the northern mariana islands": "MP",
}

STATE_CODES = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR",
    "California": "CA", "Colorado": "CO", "Connecticut": "CT", "Delaware": "DE",
    "District of Columbia": "DC", "Florida": "FL", "Georgia": "GA", "Hawaii": "HI",
    "Idaho": "ID", "Illinois": "IL", "Indiana": "IN", "Iowa": "IA",
    "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME",
    "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN",
    "Mississippi": "MS", "Missouri": "MO", "Montana": "MT", "Nebraska": "NE",
    "Nevada": "NV", "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM",
    "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH",
    "Oklahoma": "OK", "Oregon": "OR", "Pennsylvania": "PA", "Puerto Rico": "PR",
    "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD",
    "Tennessee": "TN", "Texas": "TX", "Utah": "UT", "Vermont": "VT",
    "Virginia": "VA", "Washington": "WA", "West Virginia": "WV",
    "Wisconsin": "WI", "Wyoming": "WY",
}
STATE_BY_UPPER = {name.upper(): code for name, code in STATE_CODES.items()}
STATE_BY_LOWER = {name.lower(): code for name, code in STATE_CODES.items()}


def normalize_state(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = str(value).replace(".", " ").strip()
    if not cleaned:
        return None
    upper = cleaned.upper()
    if len(upper) == 2 and upper.isalpha():
        return upper
    return STATE_BY_LOWER.get(cleaned.lower()) or STATE_BY_UPPER.get(upper)


def point_in_ring(x: float, y: float, ring: list[list[float]]) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < ((xj - xi) * (y - yi)) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def load_shapes():
    payload = json.loads(SHAPES_PATH.read_text())
    shapes = []
    for feature in payload.get("features", []):
        properties = feature.get("properties") or {}
        label = properties.get("name") or properties.get("NAME") or properties.get("BASENAME") or ""
        state = normalize_state(label) or TERRITORY_CODES.get(str(label).lower())
        if not state or not feature.get("geometry"):
            continue
        geometry = feature["geometry"]
        polygons = (
            [geometry["coordinates"]] if geometry["type"] == "Polygon"
            else geometry["coordinates"] if geometry["type"] == "MultiPolygon"
            else []
        )
        for polygon in polygons:
            ring = polygon[0] if polygon else None
            if not ring or len(ring) < 3:
                continue
            lons = [point[0] for point in ring]
            lats = [point[1] for point in ring]
            shapes.append({
                "state": state,
                "ring": ring,
                "bbox": (min(lons), min(lats), max(lons), max(lats)),
                "area": (max(lons) - min(lons)) * (max(lats) - min(lats)),
            })
    return shapes


def state_for_point(lat: float, lon: float, shapes) -> str | None:
    best = None
    for shape in shapes:
        min_lon, min_lat, max_lon, max_lat = shape["bbox"]
        if lon < min_lon or lon > max_lon or lat < min_lat or lat > max_lat:
            continue
        if not point_in_ring(lon, lat, shape["ring"]):
            continue
        if best is None or shape["area"] < best["area"]:
            best = shape
    return best["state"] if best else None


def connect(release: str) -> duckdb.DuckDBPyConnection:
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute("INSTALL spatial; LOAD spatial;")
    con.execute("SET s3_region='us-west-2';")
    con.execute("SET threads=8;")
    con.execute("SET preserve_insertion_order=false;")
    return con


def us_bbox_clause() -> str:
    # The contiguous US, Alaska, Hawaii, Puerto Rico/USVI, Guam/CNMI and American
    # Samoa. A single continental box would silently drop every territory.
    return """
      (
        (bbox.xmin BETWEEN -179 AND -66 AND bbox.ymin BETWEEN 17 AND 72)
        OR (bbox.xmin BETWEEN 144 AND 146 AND bbox.ymin BETWEEN 13 AND 21)
        OR (bbox.xmin BETWEEN -171 AND -168 AND bbox.ymin BETWEEN -15 AND -13)
        OR (bbox.xmin BETWEEN -65.2 AND -64.3 AND bbox.ymin BETWEEN 17.6 AND 18.8)
        OR (bbox.xmin BETWEEN 172 AND 180 AND bbox.ymin BETWEEN 51 AND 72)
      )
    """


def count_by_region(con: duckdb.DuckDBPyConnection, release: str, min_confidence: float):
    query = f"""
      SELECT
        coalesce(addresses[1].region, '') AS region,
        count(*) AS n,
        count(*) FILTER (WHERE emails IS NOT NULL AND len(emails) > 0) AS with_email,
        count(*) FILTER (WHERE websites IS NOT NULL AND len(websites) > 0) AS with_web,
        count(*) FILTER (WHERE socials IS NOT NULL AND len(socials) > 0) AS with_social
      FROM read_parquet('{S3_GLOB.format(release=release)}', hive_partitioning=1)
      WHERE {us_bbox_clause()}
        AND (list_contains(taxonomy.hierarchy, 'bookstore') OR taxonomy.primary = 'bookstore')
        AND confidence >= ?
        AND (operating_status IS NULL OR operating_status <> 'permanently_closed')
      GROUP BY 1
      ORDER BY n DESC
    """
    rows = con.execute(query, [min_confidence]).fetchall()
    total = 0
    with_email = 0
    with_web = 0
    print("region,n,email,web,social")
    for region, n, emails, websites, socials in rows:
        total += n
        with_email += emails or 0
        with_web += websites or 0
        print(f"{region},{n},{emails},{websites},{socials}")
    print(f"total,{total},{with_email},{with_web}")
    return rows


def export_lite(con: duckdb.DuckDBPyConnection, path: Path, min_confidence: float, release: str):
    """Write the reproducible lean extract used by --from-parquet.

    The bounding-box predicate must come first so DuckDB pushes it into the
    Parquet scan; putting the category predicate first makes a national scan
    take tens of minutes instead of a few.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    escaped = str(path).replace("'", "''")
    query = f"""
      COPY (
        SELECT id, names.primary AS name, websites, emails,
               addresses[1].locality AS city, addresses[1].postcode AS postcode,
               brand.names.primary AS brand,
               ST_X(geometry) AS lon, ST_Y(geometry) AS lat
        FROM read_parquet('{S3_GLOB.format(release=release)}', hive_partitioning=1)
        WHERE {us_bbox_clause()}
          AND (taxonomy.primary = 'bookstore' OR list_contains(taxonomy.hierarchy, 'bookstore'))
          AND confidence >= ?
          AND (operating_status IS NULL OR operating_status NOT IN ('closed', 'permanently_closed'))
          AND names.primary IS NOT NULL
      ) TO '{escaped}' (FORMAT PARQUET)
    """
    con.execute(query, [min_confidence])
    total = con.execute("SELECT count(*) FROM read_parquet(?)", [str(path)]).fetchone()[0]
    print(f"Wrote {total:,} lean rows to {path}", flush=True)
    return total


def harvest(con: duckdb.DuckDBPyConnection, release: str, min_confidence: float):
    query = f"""
      SELECT
        id,
        names.primary AS name,
        brand.names.primary AS brand,
        addresses[1].freeform AS street,
        addresses[1].locality AS city,
        addresses[1].postcode AS postcode,
        addresses[1].region AS region,
        addresses[1].country AS country,
        websites,
        phones,
        emails,
        socials,
        operating_status,
        confidence,
        ST_X(geometry) AS lon,
        ST_Y(geometry) AS lat
      FROM read_parquet('{S3_GLOB.format(release=release)}', hive_partitioning=1)
      WHERE {us_bbox_clause()}
        AND (list_contains(taxonomy.hierarchy, 'bookstore') OR taxonomy.primary = 'bookstore')
        AND confidence >= ?
        AND (operating_status IS NULL OR operating_status <> 'permanently_closed')
        AND names.primary IS NOT NULL
    """
    rows = con.execute(query, [min_confidence]).fetchall()
    print(f"Overture returned {len(rows):,} candidate rows", flush=True)
    return rows


def normalize_row(row, shapes):
    (
        place_id, name, brand, street, city, postcode, region, country,
        websites, phones, emails, socials, operating_status, confidence,
        lon, lat,
    ) = row
    if not name or lat is None or lon is None:
        return None
    if str(operating_status or "").lower() in {"closed", "permanently_closed"}:
        return None
    if country and country != "US" and not (region or "").startswith("US-"):
        return None
    state = None
    if region and str(region).startswith("US-"):
        state = normalize_state(str(region)[3:])
    if not state:
        state = state_for_point(float(lat), float(lon), shapes)
    if not state:
        return None
    licenses = []
    return {
        "id": place_id,
        "name": str(name).strip(),
        "lat": round(float(lat), 6),
        "lon": round(float(lon), 6),
        # Keep the arrays: the JS normaliser picks the first usable value and
        # rejects placeholders instead of trusting the first array entry.
        "websites": websites or [],
        "phones": phones or [],
        "emails": emails or [],
        "socials": socials or [],
        "street": street,
        "city": city,
        "postcode": postcode,
        "state": state,
        "brand": brand,
        "confidence": float(confidence) if confidence is not None else None,
        "operatingStatus": operating_status,
        "licenses": licenses,
    }


def normalize_lite_row(row, shapes):
    """Normalise the lean export, with optional city and postcode."""
    values = list(row)
    brand = None
    if len(values) >= 9:
        place_id, name, websites, emails, city, postcode, brand, lon, lat = values[:9]
    elif len(values) >= 8:
        place_id, name, websites, emails, city, postcode, lon, lat = values[:8]
    else:
        place_id, name, websites, emails, lon, lat = values[:6]
        city, postcode = None, None
    if not name or lat is None or lon is None:
        return None
    state = state_for_point(float(lat), float(lon), shapes)
    if not state:
        return None
    return {
        "id": place_id,
        "name": str(name).strip(),
        "lat": round(float(lat), 6),
        "lon": round(float(lon), 6),
        "websites": websites or [],
        "emails": emails or [],
        "city": str(city).strip() if city else None,
        "postcode": str(postcode).strip() if postcode else None,
        "brand": str(brand).strip() if brand else None,
        "state": state,
        "licenses": [],
    }


def write_state_files(records, release: str, out_dir: Path, fetched_at: str):
    out_dir.mkdir(parents=True, exist_ok=True)
    by_state = {}
    for record in records:
        by_state.setdefault(record["state"], []).append(record)
    written = []
    for state in sorted(by_state):
        state_records = sorted(by_state[state], key=lambda item: (item["name"].lower(), item["id"]))
        payload = {
            "source": "overture",
            "release": release,
            "state": state,
            "fetchedAt": fetched_at,
            # The dataset-level licences are recorded in the coverage report.
            "licenses": [],
            "records": state_records,
        }
        path = out_dir / f"US-{state}.json"
        # Write beside the target so a crash never leaves half a state file.
        with tempfile.NamedTemporaryFile(
            "w", encoding="utf-8", dir=out_dir, prefix=f".{path.name}.", delete=False
        ) as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=1)
            handle.write("\n")
            temp = Path(handle.name)
        temp.replace(path)
        written.append((state, len(state_records), path))
    return written


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", default=DEFAULT_RELEASE)
    parser.add_argument("--min-confidence", type=float, default=0.6)
    parser.add_argument("--count", action="store_true", help="only report counts")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument(
        "--from-parquet",
        type=Path,
        help="import a lean Parquet export instead of scanning Overture S3",
    )
    parser.add_argument(
        "--export-lite",
        type=Path,
        help="write a reproducible lean Parquet export and exit",
    )
    args = parser.parse_args()

    if not SHAPES_PATH.exists():
        print(f"Missing {SHAPES_PATH}; the state lookup needs it.", file=sys.stderr)
        return 1

    started = time.time()
    if args.from_parquet and args.export_lite:
        print("Choose either --export-lite or --from-parquet, not both.", file=sys.stderr)
        return 1
    if args.from_parquet:
        con = duckdb.connect()
        rows = con.execute("SELECT * FROM read_parquet(?)", [str(args.from_parquet)]).fetchall()
        shapes = load_shapes()
        records = []
        for row in rows:
            record = normalize_lite_row(row, shapes)
            if record is not None:
                records.append(record)
        fetched_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        written = write_state_files(records, args.release, args.out, fetched_at)
        print(
            f"Wrote {sum(count for _, count, _ in written):,} records to "
            f"{len(written)} state files from {args.from_parquet}",
            flush=True,
        )
        print(f"Elapsed {time.time() - started:.1f}s")
        return 0

    con = connect(args.release)
    if args.export_lite:
        export_lite(con, args.export_lite, args.min_confidence, args.release)
        print(f"Elapsed {time.time() - started:.1f}s")
        return 0
    if args.count:
        count_by_region(con, args.release, args.min_confidence)
        print(f"elapsed {time.time() - started:.1f}s")
        return 0

    shapes = load_shapes()
    rows = harvest(con, args.release, args.min_confidence)
    fetched_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    records = []
    skipped = 0
    for row in rows:
        record = normalize_row(row, shapes)
        if record is None:
            skipped += 1
            continue
        records.append(record)
    written = write_state_files(records, args.release, args.out, fetched_at)
    print(
        f"Wrote {sum(count for _, count, _ in written):,} records to "
        f"{len(written)} state files ({skipped:,} skipped: no US state or unusable address)",
        flush=True,
    )
    print(f"Elapsed {time.time() - started:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
