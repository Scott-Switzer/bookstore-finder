#!/usr/bin/env node
// Build the national directory from data/osm-us/US-*.json.
//
// Outputs (all gitignored, like data/seed.sql):
//   data/us-bookstores.json   normalised records, deduplicated
//   data/us-bookstores.csv    spreadsheet-friendly
//   data/us-bookstores.sql    upsert into the bookstore_directory table
//   data/us-bookstores-report.md  coverage and contactability summary
//
// Data © OpenStreetMap contributors, ODbL 1.0.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import {
  isChain,
  isUsableEmail,
  loadStateShapes,
  mergeDuplicates,
  normalizeUrl,
  parseAddress,
  sqlValue,
  stateForPoint,
  toCsv,
} from "./lib/directory.mjs";

const IN_DIR = "data/osm-us";
const SHAPES_PATH = "data/us-states.geojson";
const has = (name) => process.argv.includes(`--${name}`);
const OUT_JSON = "data/us-bookstores.json";
const OUT_CSV = "data/us-bookstores.csv";
const OUT_SQL = "data/us-bookstores.sql";
const OUT_REPORT = "data/us-bookstores-report.md";

function normalizeElement(element, stateCode) {
  const tags = element.tags || {};
  const name = String(tags.name || tags["name:en"] || "").trim();
  if (!name) return null;

  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const address = parseAddress(tags);
  const website = normalizeUrl(tags.website || tags["contact:website"]);
  const chain = isChain(tags, name);

  return {
    id: `osm-${element.type}-${element.id}`,
    osmType: element.type,
    osmId: String(element.id),
    name,
    street: address.street,
    unit: address.unit,
    city: address.city,
    state: address.state || stateCode,
    postcode: address.postcode,
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    website,
    phone: tags.phone || tags["contact:phone"] || null,
    email: isUsableEmail(tags.email || tags["contact:email"])
      ? String(tags.email || tags["contact:email"]).trim().toLowerCase()
      : null,
    instagram: tags["contact:instagram"] || null,
    facebook: tags["contact:facebook"] || null,
    openingHours: tags.opening_hours || null,
    description: tags.description || null,
    brand: tags.brand || tags["brand:wikidata"] || null,
    isIndie: chain ? 0 : 1,
    source: "osm",
    sourceUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
    checkedAt: tags.check_date || null,
  };
}

// Enrichment fields are owned by enrich-contacts.mjs. Rebuilding from the raw
// harvest must carry them across by id, or one `directory:build` silently wipes
// every scraped email.
const ENRICHED_FIELDS = [
  "email",
  "instagram",
  "facebook",
  "emailSource",
  "contactPage",
  "enrichedAt",
  "enrichmentStatus",
];

function loadEnrichment() {
  const map = new Map();
  if (!existsSync(OUT_JSON)) return map;
  try {
    const previous = JSON.parse(readFileSync(OUT_JSON, "utf8"));
    for (const record of Array.isArray(previous) ? previous : []) {
      if (!record.enrichedAt) continue;
      // Index by every id the record absorbed, so a dedupe that changes which
      // listing is primary does not orphan its scraped contact details.
      for (const id of [record.id, ...(record.mergedIds || [])]) map.set(id, record);
    }
  } catch {
    return map;
  }
  return map;
}

function loadRecords() {
  if (!existsSync(IN_DIR)) {
    throw new Error(`No harvest found at ${IN_DIR}. Run: npm run fetch:us`);
  }
  const files = readdirSync(IN_DIR)
    .filter((file) => /^US-(ALL|[A-Z]{2})\.json$/.test(file))
    .sort();
  const byId = new Map();
  const osmTimestamps = {};
  const shapes = existsSync(SHAPES_PATH) ? loadStateShapes(JSON.parse(readFileSync(SHAPES_PATH, "utf8"))) : [];

  for (const file of files) {
    const payload = JSON.parse(readFileSync(`${IN_DIR}/${file}`, "utf8"));
    const stateCode = payload.state && payload.state !== "US" ? payload.state : null;
    const label = stateCode || "US";
    osmTimestamps[label] = payload.osmTimestamp || null;
    for (const element of payload.elements || []) {
      if ((element.tags || {}).shop !== "books") continue;
      const record = normalizeElement(element, stateCode);
      if (!record) continue;
      if (!record.state && shapes.length) record.state = stateForPoint(record.lat, record.lon, shapes);
      if (!byId.has(record.id)) byId.set(record.id, record);
    }
  }

  return { records: [...byId.values()], files, osmTimestamps };
}

function summarize(records) {
  const total = records.length;
  const indie = records.filter((record) => record.isIndie === 1);
  const withWebsite = records.filter((record) => record.website).length;
  const withPhone = records.filter((record) => record.phone).length;
  const withEmail = records.filter((record) => record.email).length;
  const withSocial = records.filter((record) => record.instagram || record.facebook).length;
  const withAnyContact = records.filter(
    (record) => record.website || record.phone || record.email || record.instagram || record.facebook,
  ).length;
  const withHours = records.filter((record) => record.openingHours).length;
  return { total, indie: indie.length, withWebsite, withPhone, withEmail, withSocial, withAnyContact, withHours };
}

function byState(records) {
  const map = new Map();
  for (const record of records) {
    const key = record.state || "??";
    if (!map.has(key)) map.set(key, { state: key, total: 0, indie: 0, email: 0, website: 0 });
    const entry = map.get(key);
    entry.total += 1;
    if (record.isIndie === 1) entry.indie += 1;
    if (record.email) entry.email += 1;
    if (record.website) entry.website += 1;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

function percent(part, whole) {
  return whole ? `${((part / whole) * 100).toFixed(0)}%` : "0%";
}

function buildReport({ records, summary, mergedCount, stateRows, files, osmTimestamps }) {
  const lines = [
    "# US bookstore directory — coverage report",
    "",
    `Generated ${new Date().toISOString()} from ${files.length} harvest file${files.length === 1 ? "" : "s"}.`,
    "",
    "This is **OpenStreetMap's coverage**, not a census of every US bookshop. Stores missing from",
    "OSM, association members that are not mapped, and shops not tagged `shop=books` are absent.",
    "Overture Maps Places and the ABA member directory are the next sources to close those gaps.",
    "",
    "Data © OpenStreetMap contributors, ODbL 1.0. Any published derivative database must stay ODbL.",
    "",
    "## Totals",
    "",
    `- Bookshops: **${summary.total}** (${summary.indie} independent, ${summary.total - summary.indie} chain)`,
    `- With a website: ${summary.withWebsite} (${percent(summary.withWebsite, summary.total)})`,
    `- With a phone: ${summary.withPhone} (${percent(summary.withPhone, summary.total)})`,
    `- With an email (OSM or site-enriched): ${summary.withEmail} (${percent(summary.withEmail, summary.total)})`,
    `- With a social profile (OSM or site-enriched): ${summary.withSocial} (${percent(summary.withSocial, summary.total)})`,
    `- Reachable somehow (web, phone, email, social): ${summary.withAnyContact} (${percent(summary.withAnyContact, summary.total)})`,
    `- With opening hours: ${summary.withHours} (${percent(summary.withHours, summary.total)})`,
    `- Duplicate listings merged: ${mergedCount}`,
    "",
    "## By state",
    "",
    "| State | Shops | Independent | Website | Email |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...stateRows.map(
      (row) => `| ${row.state} | ${row.total} | ${row.indie} | ${row.website} | ${row.email} |`,
    ),
    "",
    "## Harvest freshness",
    "",
    "| State | OSM snapshot |",
    "| --- | --- |",
    ...Object.entries(osmTimestamps)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([state, timestamp]) => `| ${state} | ${timestamp || "unknown"} |`),
  ];
  return `${lines.join("\n")}\n`;
}

function buildSql(records) {
  const now = new Date().toISOString();
  const columns = [
    "id",
    "osm_type",
    "osm_id",
    "name",
    "street",
    "unit",
    "city",
    "state",
    "postcode",
    "lat",
    "lon",
    "website",
    "phone",
    "email",
    "instagram",
    "facebook",
    "opening_hours",
    "description",
    "brand",
    "is_indie",
    "source",
    "source_url",
    "checked_at",
    "imported_at",
  ];
  const lines = [
    "-- Generated by scripts/build-directory.mjs from data/osm-us/*.json",
    "-- Bookshop data © OpenStreetMap contributors, ODbL 1.0.",
    "-- Reloading this file replaces the directory instead of duplicating it.",
    "DELETE FROM bookstore_directory;",
    "PRAGMA foreign_keys = ON;",
    "",
  ];
  for (const record of records) {
    const values = [
      record.id,
      record.osmType,
      record.osmId,
      record.name,
      record.street,
      record.unit,
      record.city,
      record.state,
      record.postcode,
      record.lat,
      record.lon,
      record.website,
      record.phone,
      record.email,
      record.instagram,
      record.facebook,
      record.openingHours,
      record.description,
      record.brand,
      record.isIndie,
      record.source,
      record.sourceUrl,
      record.checkedAt,
      now,
    ];
    lines.push(
      `INSERT INTO bookstore_directory (${columns.join(", ")}) VALUES (${values
        .map(sqlValue)
        .join(", ")}) ON CONFLICT(id) DO UPDATE SET ${columns
        .filter((column) => column !== "id")
        .map((column) => {
          const value = values[columns.indexOf(column)];
          return `${column} = ${sqlValue(value)}`;
        })
        .join(", ")};`,
    );
  }
  return `${lines.join("\n")}\n`;
}

const CSV_COLUMNS = [
  { key: "id", label: "id" },
  { key: "name", label: "name" },
  { key: "city", label: "city" },
  { key: "state", label: "state" },
  { key: "postcode", label: "postcode" },
  { key: "street", label: "street" },
  { key: "unit", label: "unit" },
  { key: "lat", label: "lat" },
  { key: "lon", label: "lon" },
  { key: "website", label: "website" },
  { key: "phone", label: "phone" },
  { key: "email", label: "email" },
  { key: "instagram", label: "instagram" },
  { key: "facebook", label: "facebook" },
  { key: "openingHours", label: "opening_hours" },
  { key: "isIndie", label: "is_indie" },
  { key: "brand", label: "brand" },
  { key: "sourceUrl", label: "source_url" },
  { key: "checkedAt", label: "checked_at" },
];

function main() {
  const { records, files, osmTimestamps } = loadRecords();
  const deduped = mergeDuplicates(records);
  const enrichment = has("no-merge") ? new Map() : loadEnrichment();
  let mergedEnrichment = 0;
  let staleEnrichment = 0;
  for (const record of deduped.records) {
    const previous = enrichment.get(record.id);
    if (!previous) continue;
    // A different website means the old contact details are unverified: drop them.
    if (previous.website && record.website && previous.website !== record.website) {
      staleEnrichment += 1;
      continue;
    }
    for (const field of ENRICHED_FIELDS) {
      if (field === "email" && (record.email || !isUsableEmail(previous.email))) continue;
      if (previous[field] !== undefined && previous[field] !== null && previous[field] !== "") {
        record[field] = previous[field];
      }
    }
    mergedEnrichment += 1;
  }
  const sorted = deduped.records.sort(
    (a, b) =>
      String(a.state || "").localeCompare(String(b.state || "")) ||
      String(a.city || "").localeCompare(String(b.city || "")) ||
      a.name.localeCompare(b.name),
  );
  const summary = summarize(sorted);
  const stateRows = byState(sorted);

  writeFileSync(OUT_JSON, `${JSON.stringify(sorted, null, 2)}\n`);
  writeFileSync(OUT_CSV, toCsv(sorted, CSV_COLUMNS));
  writeFileSync(OUT_SQL, buildSql(sorted));
  writeFileSync(
    OUT_REPORT,
    buildReport({
      records: sorted,
      summary,
      mergedCount: deduped.mergedCount,
      stateRows,
      files,
      osmTimestamps,
    }),
  );

  console.log(`Harvest files: ${files.length}`);
  console.log(
    `Bookshops: ${summary.total} (${summary.indie} indie) | website ${summary.withWebsite} | phone ${summary.withPhone} | email ${summary.withEmail} | social ${summary.withSocial}`,
  );
  console.log(
    `Carried over enrichment for ${mergedEnrichment} records${staleEnrichment ? `, dropped ${staleEnrichment} stale (website changed)` : ""}`,
  );
  console.log(`Merged ${deduped.mergedCount} duplicate listings`);
  console.log(`Wrote ${OUT_JSON}, ${OUT_CSV}, ${OUT_SQL}, ${OUT_REPORT}`);
  const missingState = sorted.filter((record) => !record.state).length;
  if (missingState) console.log(`Warning: ${missingState} records have no state`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
