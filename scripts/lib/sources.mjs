// Helpers for adding permitted bookstore sources to the national directory,
// benchmarking coverage against the official BLS establishment count, and
// turning address lists into map-ready rows with the Census geocoder.
//
// Everything here is pure (or takes an injected fetch) so the importer, the
// coverage report and the tests share one implementation.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  csvEscape,
  isChain,
  isUsableEmail,
  normalizeName,
  normalizeState,
  normalizeUrl,
  parseCsv,
  parseCsvRows,
} from "./directory.mjs";

// Census state FIPS prefixes used by the BLS QCEW API.
export const FIPS_STATE = {
  "01": "AL",
  "02": "AK",
  "04": "AZ",
  "05": "AR",
  "06": "CA",
  "08": "CO",
  "09": "CT",
  "10": "DE",
  "11": "DC",
  "12": "FL",
  "13": "GA",
  "15": "HI",
  "16": "ID",
  "17": "IL",
  "18": "IN",
  "19": "IA",
  "20": "KS",
  "21": "KY",
  "22": "LA",
  "23": "ME",
  "24": "MD",
  "25": "MA",
  "26": "MI",
  "27": "MN",
  "28": "MS",
  "29": "MO",
  "30": "MT",
  "31": "NE",
  "32": "NV",
  "33": "NH",
  "34": "NJ",
  "35": "NM",
  "36": "NY",
  "37": "NC",
  "38": "ND",
  "39": "OH",
  "40": "OK",
  "41": "OR",
  "42": "PA",
  "44": "RI",
  "45": "SC",
  "46": "SD",
  "47": "TN",
  "48": "TX",
  "49": "UT",
  "50": "VT",
  "51": "VA",
  "53": "WA",
  "54": "WV",
  "55": "WI",
  "56": "WY",
  "66": "GU",
  "72": "PR",
  "78": "VI",
};

// BLS QCEW: private book retailers and news dealers (NAICS 2022 459210).
// This is a benchmark of employer establishments, not a census of bookshops:
// it excludes non-employers and public/university stores, and includes news
// dealers. Read the ratio as a sanity check, never as a coverage ceiling.
export const QCEW_INDUSTRY = "459210";
export const QCEW_LABEL = "NAICS 459210: book retailers and news dealers, private";
export const QCEW_SOURCE = "https://www.bls.gov/cew/downloadable-data-files.htm";
export const QCEW_API = "https://data.bls.gov/cew/data/api";

const FIELD_ALIASES = {
  name: ["name", "shop_name", "store_name", "business_name", "bookstore", "title"],
  street: ["street", "address", "address1", "address_line1", "street_address", "location"],
  city: ["city", "town", "locality", "municipality"],
  state: ["state", "state_code", "province", "region"],
  postcode: ["postcode", "zip", "zip_code", "postal_code", "zipcode"],
  lat: ["lat", "latitude"],
  lon: ["lon", "lng", "long", "longitude"],
  website: ["website", "url", "site", "web", "homepage"],
  phone: ["phone", "telephone", "tel", "phone_number"],
  email: ["email", "e_mail", "contact_email", "email_address"],
  instagram: ["instagram", "instagram_url", "ig"],
  facebook: ["facebook", "facebook_url", "fb"],
  openingHours: ["opening_hours", "openinghours", "hours", "open_hours"],
  description: ["description", "notes", "about", "summary"],
  brand: ["brand", "chain"],
  isIndie: ["is_indie", "isindie", "indie", "independent"],
  sourceUrl: ["source_url", "sourceurl", "listing_url", "permalink", "profile_url", "member_url"],
  sourceId: ["id", "source_id", "sourceid", "record_id", "store_id", "member_id", "listing_id"],
  checkedAt: ["checked_at", "checkedat", "last_checked", "updated_at", "verified_at"],
};

/** Lowercase a header or key for alias matching: "Store Name" -> "store_name". */
export function normalizeKey(value) {
  return String(value || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

const SOURCE_SLUG = /^[a-z0-9][a-z0-9-]{1,47}$/;
const RESERVED_SOURCE_SLUGS = new Set(["osm", "overture"]);

/**
 * Validate a source slug. `osm` and `overture` are reserved for the base
 * layers: an imported row tagged `osm` would be counted as OpenStreetMap data
 * and break the attribution and licence story.
 */
export function assertSourceSlug(value) {
  const slug = String(value || "").trim();
  if (!SOURCE_SLUG.test(slug)) {
    throw new Error(
      "A source needs a slug of 2–48 lowercase letters, digits or dashes (for example caliba).",
    );
  }
  if (RESERVED_SOURCE_SLUGS.has(slug)) {
    throw new Error(`"${slug}" is reserved for the base directory; choose a different source name.`);
  }
  return slug;
}

/** A stable, URL-safe source slug such as `caliba` or `pnba-members`. */
export function sourceSlug(value) {
  const slug = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return assertSourceSlug(slug);
}

function pick(raw, key) {
  const normalized = new Map();
  for (const [rawKey, rawValue] of Object.entries(raw || {})) {
    normalized.set(normalizeKey(rawKey), rawValue);
  }
  for (const alias of FIELD_ALIASES[key]) {
    if (normalized.has(alias)) {
      const value = normalized.get(alias);
      if (value !== null && value !== undefined && String(value).trim() !== "") return value;
    }
  }
  return null;
}

function clean(value, max = 240) {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  if (!text || text === "-") return null;
  return text.slice(0, max);
}

function number(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace(/[^\d.+-]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Broad US bounding boxes, including Alaska, Hawaii and the territories. */
export function isUsCoordinates(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return (
    (lat >= 24 && lat <= 50 && lon >= -125 && lon <= -66) ||
    (lat >= 51 && lat <= 72 && lon >= -170 && lon <= -129) ||
    (lat >= 18.8 && lat <= 22.3 && lon >= -160.3 && lon <= -154.7) ||
    (lat >= 17.6 && lat <= 18.6 && lon >= -67.3 && lon <= -64.5) ||
    (lat >= 13 && lat <= 21 && lon >= 144 && lon <= 146) ||
    (lat >= -14.5 && lat <= -11 && lon >= -171 && lon <= -168)
  );
}

/** Accept a full profile URL or a bare @handle and return a canonical profile URL. */
export function normalizeSocial(value, host) {
  const text = clean(value, 200);
  if (!text) return null;
  const expected = String(host || "")
    .replace(/^www\./i, "")
    .toLowerCase();
  if (!expected) return null;
  const url = normalizeUrl(text);
  if (url) {
    let hostname;
    try {
      hostname = new URL(url).hostname;
    } catch {
      return null;
    }
    const actual = hostname.replace(/^www\./i, "").toLowerCase();
    // A profile URL must belong to the platform, not just be any http(s) URL.
    if (actual !== expected && !actual.endsWith(`.${expected}`)) return null;
    const pathname = new URL(url).pathname.toLowerCase();
    // Share dialogs, login pages, posts, stories and videos are not profiles.
    const blocked =
      /^\/(?:sharer|share|dialog|login)(?:[./]|$)/.test(pathname) ||
      (expected === "instagram.com" &&
        /^\/(?:accounts|p|reels?|stories|tv|explore)(?:[./]|$)/.test(pathname)) ||
      (expected === "facebook.com" &&
        /^\/(?:photo|watch|permalink\.php|story\.php|reel|video\.php|groups|events)(?:[./]|$)/.test(
          pathname,
        ));
    if (blocked) return null;
    return url.replace(/[?#].*$/, "");
  }
  if (/\s/.test(text) || text.includes(".")) return null;
  const handle = text.replace(/^@+/, "").replace(/[^A-Za-z0-9_.]/g, "");
  if (handle.length < 2) return null;
  return `https://www.${expected}/${handle}`;
}

function truthyIndie(value) {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim().toLowerCase();
  if (["0", "false", "no", "chain", "not independent"].includes(text)) return 0;
  if (["1", "true", "yes", "indie", "independent"].includes(text)) return 1;
  return null;
}

/**
 * Normalise one row from a permitted member list, shop submission export or
 * other licensed directory into the national-directory record shape.
 * Returns `{ record, reason }`; `reason` is set when the row cannot be used.
 */
export function normalizeSourceRecord(raw, meta = {}) {
  const source = meta.source;
  const name = clean(pick(raw, "name"), 160);
  if (!name) return { record: null, reason: "missing-name" };

  const state = normalizeState(pick(raw, "state"));
  const lat = number(pick(raw, "lat"));
  const lon = number(pick(raw, "lon"));
  const hasCoordinates = lat !== null && lon !== null;
  if (hasCoordinates && (!isUsCoordinates(lat, lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)) {
    return { record: null, reason: "outside-us" };
  }
  if (!hasCoordinates && !state) return { record: null, reason: "missing-state-and-coordinates" };

  const website = normalizeUrl(pick(raw, "website"));
  const rawEmail = clean(pick(raw, "email"));
  const email = rawEmail && isUsableEmail(rawEmail) ? rawEmail.toLowerCase() : null;
  const candidateUrl = normalizeUrl(pick(raw, "sourceUrl"));
  const sourceUrl = candidateUrl || meta.sourceUrl || null;
  const brand = clean(pick(raw, "brand"), 120);
  const explicitIndie = truthyIndie(pick(raw, "isIndie"));
  const chain = isChain(brand ? { brand } : {}, name, website);

  const sourceRecordId = clean(pick(raw, "sourceId"), 80);
  const recordSlug = sourceRecordId
    ? sourceRecordId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
    : "";
  // A member list's local id is not guaranteed unique (many use 1, 2, 3...).
  // Hashing the identity fields keeps two rows with the same local id apart,
  // and stays stable when only phone, email or website changes.
  const identity = [
    sourceRecordId || "",
    normalizeName(name),
    normalizeName(pick(raw, "street") || ""),
    normalizeName(pick(raw, "city") || ""),
    state || "",
    clean(pick(raw, "postcode"), 12) || "",
  ].join("|");
  const identityHash = createHash("sha256").update(identity).digest("hex").slice(0, 8);
  const id = `${source}-${recordSlug || "row"}-${identityHash}`;

  return {
    record: {
      id,
      osmType: null,
      osmId: null,
      name,
      street: clean(pick(raw, "street")),
      unit: null,
      city: clean(pick(raw, "city"), 120),
      state,
      postcode: clean(pick(raw, "postcode"), 12),
      lat: hasCoordinates ? Number(lat.toFixed(6)) : null,
      lon: hasCoordinates ? Number(lon.toFixed(6)) : null,
      website,
      phone: clean(pick(raw, "phone"), 60),
      email,
      instagram: normalizeSocial(pick(raw, "instagram"), "instagram.com"),
      facebook: normalizeSocial(pick(raw, "facebook"), "facebook.com"),
      openingHours: clean(pick(raw, "openingHours"), 240),
      description: clean(pick(raw, "description"), 600),
      brand,
      isIndie: explicitIndie ?? (chain ? 0 : 1),
      source,
      sourceUrl,
      checkedAt: clean(pick(raw, "checkedAt"), 32) || meta.checkedAt || null,
      emailSource: email ? `source:${source}` : null,
    },
    reason: null,
  };
}

/** Read a CSV or JSON export into an array of row objects. */
export function parseSourceFile(text, { format, label = "source" } = {}) {
  const kind = format || (String(text).trim().startsWith("[") || String(text).trim().startsWith("{") ? "json" : "csv");
  if (kind === "csv") return parseCsv(text);
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`);
  }
  const rows = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.records)
      ? parsed.records
      : Array.isArray(parsed?.items)
        ? parsed.items
        : Array.isArray(parsed?.shops)
          ? parsed.shops
          : null;
  if (!rows) throw new Error(`${label} must be a JSON array or an object with a records/items/shops array.`);
  return rows;
}

/** Validate an already-normalised record from data/extra-sources/*.json. */
export function validateImportedRecord(record, meta) {
  if (!record || typeof record !== "object") return "not-an-object";
  if (!record.name || String(record.name).trim().length < 2) return "missing-name";
  if (!record.id || !String(record.id).startsWith(`${meta.source}-`)) return "bad-id";
  if (
    record.lat === null ||
    record.lat === undefined ||
    record.lat === "" ||
    record.lon === null ||
    record.lon === undefined ||
    record.lon === "" ||
    !Number.isFinite(Number(record.lat)) ||
    !Number.isFinite(Number(record.lon))
  ) {
    return "missing-coordinates";
  }
  if (!isUsCoordinates(Number(record.lat), Number(record.lon))) return "outside-us";
  return null;
}

/**
 * Validate and prepare one imported source payload. This is the single trust
 * boundary for `data/extra-sources/*.json`: the importer writes the file, the
 * build reads it through this function, and tests exercise the same path.
 *
 * Throws on a reserved/bad slug, a missing licence, no usable rows or a
 * duplicate id. `resolveState(lat, lon)` fills a missing state from coordinates.
 */
export function prepareImportedSource(payload, { file = "source", resolveState = null } = {}) {
  let source;
  try {
    source = assertSourceSlug(payload?.source);
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
  if (!Array.isArray(payload?.records)) {
    throw new Error(`${file}: no records array.`);
  }
  if (!String(payload?.license || "").trim()) {
    throw new Error(
      `${file}: no licence or permission note. Re-import it with scripts/import-source.mjs --license=..., or remove the file.`,
    );
  }

  const records = [];
  const seen = new Set();
  let skipped = 0;
  for (const record of payload.records) {
    const reason = validateImportedRecord(record, { source });
    if (reason) {
      skipped += 1;
      continue;
    }
    const recordLabel = record.id || "unknown";
    const fail = (message) => {
      throw new Error(`${file}: record ${recordLabel} ${message}`);
    };
    const website = record.website ? normalizeUrl(record.website) : null;
    if (record.website && !website) fail("has an invalid website URL.");
    const rawEmail =
      record.email === null || record.email === undefined ? "" : String(record.email).trim();
    let email = null;
    if (rawEmail) {
      if (typeof record.email !== "string" || !isUsableEmail(rawEmail)) {
        fail("has an invalid email address.");
      }
      email = rawEmail.toLowerCase();
    }
    const state = record.state ? normalizeState(record.state) : null;
    if (record.state && !state) fail(`has an unknown state (${record.state}).`);
    const isIndie = record.isIndie === true ? 1 : record.isIndie === false ? 0 : record.isIndie;
    if (isIndie !== 0 && isIndie !== 1) fail("must set isIndie to 0 or 1.");
    const rawSourceUrl = record.sourceUrl || payload.sourceUrl || null;
    const sourceUrl = rawSourceUrl ? normalizeUrl(rawSourceUrl) : null;
    if (rawSourceUrl && !sourceUrl) fail("has an invalid source URL.");
    const social = (value, host, field) => {
      if (!value) return null;
      if (/[:/]/.test(String(value)) && !normalizeUrl(value)) {
        fail(`has an invalid ${field} URL.`);
      }
      const normalized = normalizeSocial(value, host);
      if (!normalized) fail(`has an invalid ${field} profile.`);
      return normalized;
    };
    const prepared = {
      ...record,
      website,
      email,
      state,
      isIndie,
      sourceUrl,
      instagram: social(record.instagram, "instagram.com", "Instagram"),
      facebook: social(record.facebook, "facebook.com", "Facebook"),
      source,
      // Never trust an imported emailSource: every imported address is a
      // supplemental address until a human verifies it against the shop.
      emailSource: email ? `source:${source}` : null,
    };
    if (
      !prepared.state &&
      resolveState &&
      Number.isFinite(Number(prepared.lat)) &&
      Number.isFinite(Number(prepared.lon))
    ) {
      prepared.state = resolveState(Number(prepared.lat), Number(prepared.lon)) || null;
    }
    if (seen.has(prepared.id)) {
      throw new Error(
        `${file}: duplicate record id "${prepared.id}" after normalisation. Re-import the list; ids must be unique.`,
      );
    }
    seen.add(prepared.id);
    records.push(prepared);
  }
  if (!records.length) {
    throw new Error(`${file}: no valid records.`);
  }
  return {
    source,
    label: payload.label || source,
    license: String(payload.license).trim(),
    sourceUrl: payload.sourceUrl || null,
    checkedAt: payload.checkedAt || null,
    records,
    skipped,
  };
}

/** Read every permitted source file in a directory through the shared boundary. */
export function loadImportedSources(dir, { resolveState = null } = {}) {
  if (!existsSync(dir)) return { records: [], sources: [], skipped: 0 };
  const files = readdirSync(dir)
    .filter((file) => file.endsWith(".json") && !file.endsWith("-review.json"))
    .sort();
  const records = [];
  const sources = [];
  const seenSources = new Set();
  let skipped = 0;
  for (const file of files) {
    let payload;
    try {
      payload = JSON.parse(readFileSync(`${dir}/${file}`, "utf8"));
    } catch (error) {
      throw new Error(`Could not read ${dir}/${file}: ${error.message}`);
    }
    const prepared = prepareImportedSource(payload, {
      file: `${dir}/${file}`,
      resolveState,
    });
    if (seenSources.has(prepared.source)) {
      throw new Error(`${dir}/${file}: duplicate source slug "${prepared.source}".`);
    }
    seenSources.add(prepared.source);
    records.push(...prepared.records);
    skipped += prepared.skipped;
    sources.push({
      source: prepared.source,
      label: prepared.label,
      license: prepared.license,
      sourceUrl: prepared.sourceUrl,
      checkedAt: prepared.checkedAt,
      records: prepared.records.length,
    });
  }
  return { records, sources, skipped };
}

// ---------------------------------------------------------------------------
// Census batch geocoder (public domain, no key). The endpoint accepts a CSV of
// up to 10,000 addresses and returns match status plus "lon,lat".
// ---------------------------------------------------------------------------

export const CENSUS_GEOCODER =
  "https://geocoding.geo.census.gov/geocoder/locations/addressbatch";
const GEOCODER_UA = "bookloop/0.4 (bookstore directory; +https://github.com/purvab12/bookstore-finder)";

/** Build the multipart CSV body for a batch of address rows. */
export function censusAddressCsv(rows) {
  const lines = [];
  const ids = [];
  const skipped = [];
  for (const row of rows) {
    const id = String(row.id ?? "");
    if (!id || !row.street || !(row.city || row.postcode)) {
      skipped.push({ id, reason: "missing-street-or-city" });
      continue;
    }
    // The geocoder expects one address per line with the id first, and it
    // parses the file as CSV, so quote any field that contains a comma.
    lines.push([id, row.street, row.city || "", row.state || "", row.postcode || ""].map(csvEscape).join(","));
    ids.push(id);
  }
  return { csv: lines.length ? `${lines.join("\n")}\n` : "", ids, skipped };
}

/**
 * Parse the geocoder's CSV response. The endpoint returns quoted rows without a
 * header: id, input address, match status, match type, matched address,
 * "lon,lat", tiger id, side.
 */
export function parseCensusGeocodeResponse(text) {
  const matched = new Map();
  const noMatch = [];
  for (const row of parseCsvRows(text)) {
    if (!row.length) continue;
    const [id, , status, matchType, matchedAddress, coordinates] = row;
    if (!id) continue;
    if (String(status).toLowerCase() !== "match" || !coordinates) {
      noMatch.push({ id, status: status || "No_Match" });
      continue;
    }
    const [lon, lat] = String(coordinates).split(",").map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      noMatch.push({ id, status: "Bad_Coordinates" });
      continue;
    }
    matched.set(id, {
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      matchType: matchType || null,
      matchedAddress: matchedAddress || null,
    });
  }
  return { matched, noMatch };
}

/** Call the Census geocoder for one batch (injectable for tests). */
export async function geocodeBatch(rows, { fetchImpl = fetch, batchSize = 1000, delayMs = 1200 } = {}) {
  const results = new Map();
  const failures = [];
  for (let index = 0; index < rows.length; index += batchSize) {
    const slice = rows.slice(index, index + batchSize);
    const { csv, skipped } = censusAddressCsv(slice);
    failures.push(...skipped);
    if (!csv.trim()) continue;
    const form = new FormData();
    form.append("addressFile", new Blob([csv], { type: "text/csv" }), "addresses.csv");
    form.append("benchmark", "Public_AR_Current");
    form.append("format", "json");
    const response = await fetchImpl(CENSUS_GEOCODER, {
      method: "POST",
      body: form,
      headers: { "user-agent": GEOCODER_UA },
    });
    if (!response.ok) throw new Error(`Census geocoder returned HTTP ${response.status}.`);
    const parsed = parseCensusGeocodeResponse(await response.text());
    for (const [id, value] of parsed.matched) results.set(id, value);
    failures.push(...parsed.noMatch);
    if (index + batchSize < rows.length) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return { matched: results, failures };
}

// ---------------------------------------------------------------------------
// BLS QCEW benchmark
// ---------------------------------------------------------------------------

export function qcewUrl(period = "2025/2") {
  return `${QCEW_API}/${period}/industry/${QCEW_INDUSTRY}.csv`;
}

/**
 * Parse a QCEW industry CSV into private state establishment counts. Keeps the
 * statewide private row (own_code 5, agglvl 58, area_fips like 06000) and uses
 * the quarterly establishment count, or the annual average when present.
 */
export function parseQcewStateCsv(text, { period = null } = {}) {
  const rows = parseCsv(text);
  const byState = new Map();
  let year = null;
  let quarter = null;
  for (const row of rows) {
    if (row.own_code !== "5") continue;
    if (row.agglvl_code !== "58") continue;
    if (!/^\d{2}000$/.test(row.area_fips || "")) continue;
    const state = FIPS_STATE[String(row.area_fips).slice(0, 2)];
    if (!state) continue;
    const establishments = Number(row.qtrly_estabs || row.annual_avg_estabs || 0);
    if (!Number.isFinite(establishments)) continue;
    if (year === null) {
      const parsedYear = Number(row.year);
      year = Number.isFinite(parsedYear) ? parsedYear : null;
    }
    if (quarter === null && row.qtr && row.qtr !== "A") quarter = row.qtr;
    byState.set(state, (byState.get(state) || 0) + establishments);
  }
  const states = [...byState.entries()]
    .map(([state, establishments]) => ({ state, establishments }))
    .sort((a, b) => a.state.localeCompare(b.state));
  return {
    industry: QCEW_INDUSTRY,
    label: QCEW_LABEL,
    period: period || (year ? `${year}/${quarter || "a"}` : null),
    year,
    quarter,
    source: QCEW_SOURCE,
    states,
    total: states.reduce((sum, row) => sum + row.establishments, 0),
  };
}

/** Compare a directory count with the QCEW employer benchmark. */
export function benchmarkRatio(listings, benchmark) {
  if (!Number.isFinite(listings) || !Number.isFinite(benchmark) || benchmark <= 0) return null;
  return Number((listings / benchmark).toFixed(2));
}

// ---------------------------------------------------------------------------
// Coverage gaps
// ---------------------------------------------------------------------------

export function daysSince(value, now = Date.now()) {
  if (!value) return null;
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return null;
  return Math.max(0, Math.floor((now - time) / 86_400_000));
}

function isSiteFoundEmail(record) {
  return record.emailSource === "homepage" || record.emailSource === "contact-page";
}

function isDatasetEmail(record) {
  return (
    record.emailSource === "overture" || String(record.emailSource || "").startsWith("source:")
  );
}

/** Contactability flags for one record, shared by every coverage view. */
export function contactability(record) {
  const hasEmail = Boolean(record.email);
  const hasWebsite = Boolean(record.website);
  const hasPhone = Boolean(record.phone);
  const hasSocial = Boolean(record.instagram || record.facebook);
  // A source label without an address is not an email; gate every flag on it.
  const siteFoundEmail = hasEmail && isSiteFoundEmail(record);
  const datasetEmail = hasEmail && isDatasetEmail(record);
  const osmEmail = hasEmail && record.emailSource === "osm";
  // An address with no source is still unverified; do not call it site-found.
  const unknownEmail = hasEmail && !siteFoundEmail && !datasetEmail && !osmEmail;
  return {
    hasEmail,
    hasWebsite,
    hasPhone,
    hasSocial,
    reachable: hasEmail || hasWebsite || hasPhone || hasSocial,
    siteFoundEmail,
    datasetEmail,
    osmEmail,
    unknownEmail,
    unverifiedEmail: datasetEmail || osmEmail || unknownEmail,
  };
}

/**
 * Build per-state coverage rows. `benchmarks` is the object written by
 * fetch-qcew-benchmark.mjs: `{ byState: { CA: { establishments } } }`.
 * Higher `gapScore` means more actionable work: indie shops with no contact
 * channel, unverified emails, missing cities, stale enrichment and same-name
 * groups that need a human duplicate check.
 */
export function buildStateCoverage(records, benchmarks = null, { now = Date.now() } = {}) {
  const groups = new Map();
  const duplicateKeys = new Map();
  const rowFor = (state) => {
    if (!groups.has(state)) {
      groups.set(state, {
        state,
        listings: 0,
        indie: 0,
        chain: 0,
        withEmail: 0,
        siteFoundEmails: 0,
        datasetEmails: 0,
        osmEmails: 0,
        unverifiedEmails: 0,
        withWebsite: 0,
        withPhone: 0,
        withSocial: 0,
        reachable: 0,
        unreachable: 0,
        indieWithoutContact: 0,
        noWebsiteIndie: 0,
        missingCity: 0,
        missingCoordinates: 0,
        staleEnriched: 0,
        duplicateReviewGroups: 0,
      });
    }
    return groups.get(state);
  };

  for (const record of records) {
    const state = record.state || "??";
    const row = rowFor(state);
    const contact = contactability(record);
    row.listings += 1;
    if (Number(record.isIndie) === 1) row.indie += 1;
    else row.chain += 1;
    if (contact.hasEmail) row.withEmail += 1;
    if (contact.siteFoundEmail) row.siteFoundEmails += 1;
    if (contact.datasetEmail) row.datasetEmails += 1;
    if (contact.osmEmail) row.osmEmails += 1;
    if (contact.unverifiedEmail) row.unverifiedEmails += 1;
    if (contact.hasWebsite) row.withWebsite += 1;
    if (contact.hasPhone) row.withPhone += 1;
    if (contact.hasSocial) row.withSocial += 1;
    if (contact.reachable) row.reachable += 1;
    else {
      row.unreachable += 1;
      if (Number(record.isIndie) === 1) row.indieWithoutContact += 1;
    }
    if (Number(record.isIndie) === 1 && !contact.hasWebsite) row.noWebsiteIndie += 1;
    if (!record.city) row.missingCity += 1;
    if (!Number.isFinite(Number(record.lat)) || !Number.isFinite(Number(record.lon))) {
      row.missingCoordinates += 1;
    }
    const age = daysSince(record.enrichedAt, now);
    if (age !== null && age > 365) row.staleEnriched += 1;

    // A remaining same-name group in one city is either real branches or a
    // missed duplicate. Count the groups so a reviewer can look at them.
    if (record.city) {
      const key = `${normalizeName(record.name)}|${normalizeName(record.city)}|${state}`;
      duplicateKeys.set(key, (duplicateKeys.get(key) || 0) + 1);
    }
  }

  for (const key of duplicateKeys.keys()) {
    const state = key.split("|").at(-1);
    if ((duplicateKeys.get(key) || 0) > 1) rowFor(state).duplicateReviewGroups += 1;
  }

  const byState = benchmarks?.byState || {};
  // A state with zero listings is the largest possible gap; keep it visible.
  for (const state of Object.keys(byState)) {
    if (!groups.has(state)) rowFor(state);
  }
  return [...groups.values()]
    .map((row) => {
      const benchmark = Number(byState[row.state]?.establishments ?? byState[row.state] ?? NaN);
      const enriched = {
        ...row,
        benchmark: Number.isFinite(benchmark) ? benchmark : null,
        ratio: benchmarkRatio(row.listings, benchmark),
        unverifiedEmailShare: row.withEmail
          ? Number(((row.unverifiedEmails / row.withEmail) * 100).toFixed(1))
          : null,
      };
      enriched.gapScore = coverageGapScore(enriched);
      return enriched;
    })
    .sort((a, b) => b.gapScore - a.gapScore || b.listings - a.listings);
}

/** Weighted, explainable priority index; not a forecast and not a quality score. */
export function coverageGapScore(row) {
  return Math.round(
          (Number(row.indieWithoutContact) || 0) * 4 +
      (Number(row.unverifiedEmails) || 0) * 0.5 +
      (Number(row.missingCity) || 0) * 2 +
      (Number(row.noWebsiteIndie) || 0) * 1 +
      (Number(row.staleEnriched) || 0) * 0.25 +
      (Number(row.duplicateReviewGroups) || 0) * 2,
  );
}

/** Flags a reviewer should see before treating a row as an independent bookshop. */
function workQueueFlags(record) {
  const flags = [];
  if (/\b(comics?|manga)\b/i.test(record.name)) flags.push("comics");
  if (/\bfriends of (the )?[a-z .'-]{0,40}library\b/i.test(record.name)) {
    flags.push("friends-of-library");
  }
  let host = "";
  try {
    host = new URL(record.website).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    host = "";
  }
  if (
    /\b(college|university|campus)\b/i.test(record.name) ||
    /(^|\.)(edu|bkstr\.com|bncollege\.com|follett\.com)$/.test(host)
  ) {
    flags.push("campus");
  }
  if (!record.city) flags.push("missing-city");
  return flags.join("|");
}

/**
 * Row-level queue for the next contact pass. Only independent shops without a
 * site-found email are included; a shop with a website and no email is the
 * cheapest to improve, while a shop with no channel at all is the most urgent.
 * The output is a work list, not a call list: a person still verifies each row.
 */
export function buildWorkQueue(records, { limit = 500, now = Date.now() } = {}) {
  const rows = [];
  for (const record of records) {
    if (Number(record.isIndie) !== 1) continue;
    const contact = contactability(record);
    if (contact.siteFoundEmail) continue;

    let priority = 0;
    let reason = null;
    if (!contact.reachable) {
      priority += 100;
      reason = "no-contact-channel";
    } else if (contact.hasWebsite) {
      // A crawlable site with no email is cheaper than a dataset address to verify.
      priority += contact.hasEmail ? 70 : 80;
      reason = contact.unverifiedEmail ? "verify-dataset-email" : "crawl-for-email";
    } else if (contact.hasEmail) {
      priority += 60;
      reason = "verify-dataset-email";
    } else {
      priority += 30;
      reason = "social-or-phone-only";
    }
    if (!record.city) priority += 20;
    if (!contact.hasWebsite) priority += 10;
    const age = daysSince(record.enrichedAt, now);
    if (age !== null && age > 365) priority += 5;

    rows.push({
      urgency: priority,
      reason,
      flags: workQueueFlags(record),
      id: record.id,
      name: record.name,
      city: cityLabel(record.city) || "",
      state: record.state || "",
      website: record.website || "",
      email: record.email || "",
      emailSource: record.emailSource || "",
      phone: record.phone || "",
      instagram: record.instagram || "",
      facebook: record.facebook || "",
      source: record.source || "",
      sourceUrl: record.sourceUrl || "",
      checkedAt: record.checkedAt || "",
      enrichedAt: record.enrichedAt || "",
    });
  }
  const byUrgency = (a, b) =>
    b.urgency - a.urgency ||
    a.state.localeCompare(b.state) ||
    a.city.localeCompare(b.city) ||
    a.name.localeCompare(b.name);

  // Most slots go to rows with a city because they can go into a city guide;
  // keep a fifth for missing-city repair so that gap does not disappear.
  const takeBalanced = (list, count) => {
    if (list.length <= count) return list;
    const withCity = list.filter((row) => row.city);
    const withoutCity = list.filter((row) => !row.city);
    const missingQuota = Math.min(withoutCity.length, Math.round(count * 0.2));
    const cityQuota = Math.min(withCity.length, count - missingQuota);
    const selected = [
      ...withCity.slice(0, cityQuota),
      ...withoutCity.slice(0, missingQuota),
    ];
    if (selected.length < count) {
      const chosen = new Set(selected.map((row) => row.id));
      selected.push(
        ...list.filter((row) => !chosen.has(row.id)).slice(0, count - selected.length),
      );
    }
    return selected;
  };

  // Do not let the hardest rows crowd out the cheap ones. A crawlable website
  // with no email is the best hour of work; a shop with no channel at all is
  // urgent but needs a person. Take a balanced slice from each action bucket,
  // then fill any remainder by urgency.
  const actionOrder = [
    "crawl-for-email",
    "verify-dataset-email",
    "social-or-phone-only",
    "no-contact-channel",
  ];
  const buckets = new Map(actionOrder.map((reason) => [reason, []]));
  for (const row of rows) buckets.get(row.reason)?.push(row);
  for (const list of buckets.values()) list.sort(byUrgency);

  const perBucket = Math.ceil(limit / actionOrder.length);
  const selected = [];
  for (const reason of actionOrder) {
    selected.push(...takeBalanced(buckets.get(reason), perBucket));
  }
  if (selected.length < limit) {
    const chosen = new Set(selected.map((row) => row.id));
    const remaining = rows.filter((row) => !chosen.has(row.id)).sort(byUrgency);
    selected.push(...takeBalanced(remaining, limit - selected.length));
  }
  return selected.slice(0, limit);
}

/** A display label for a normalized city key: `seattle` -> `Seattle`. */
function cityLabel(value) {
  const text = String(value || "").trim();
  if (!text) return text;
  if (text !== text.toLowerCase()) return text;
  return text.replace(/\b[a-z]/g, (char) => char.toUpperCase());
}

/** City-level view, limited to places with enough rows to be a useful guide. */
export function buildCityCoverage(records, { now = Date.now(), minListings = 10, limit = 60 } = {}) {
  const groups = new Map();
  for (const record of records) {
    if (!record.city || !record.state) continue;
    // City spellings drift (`Homewood` / `homewood`); group on a normalised key.
    const key = `${normalizeName(record.city)}|${record.state}`;
    if (!groups.has(key)) {
      groups.set(key, {
        city: cityLabel(record.city),
        state: record.state,
        listings: 0,
        indie: 0,
        withEmail: 0,
        siteFoundEmails: 0,
        datasetEmails: 0,
        osmEmails: 0,
        unverifiedEmails: 0,
        reachable: 0,
        indieWithoutContact: 0,
        noWebsiteIndie: 0,
        staleEnriched: 0,
      });
    }
    const row = groups.get(key);
    const contact = contactability(record);
    row.listings += 1;
    if (Number(record.isIndie) === 1) row.indie += 1;
    if (contact.hasEmail) row.withEmail += 1;
    if (contact.siteFoundEmail) row.siteFoundEmails += 1;
    if (contact.datasetEmail) row.datasetEmails += 1;
    if (contact.osmEmail) row.osmEmails += 1;
    if (contact.unverifiedEmail) row.unverifiedEmails += 1;
    if (contact.reachable) row.reachable += 1;
    else if (Number(record.isIndie) === 1) row.indieWithoutContact += 1;
    if (Number(record.isIndie) === 1 && !contact.hasWebsite) row.noWebsiteIndie += 1;
    const age = daysSince(record.enrichedAt, now);
    if (age !== null && age > 365) row.staleEnriched += 1;
  }
  return [...groups.values()]
    .filter((row) => row.listings >= minListings)
    .map((row) => ({
      ...row,
      unverifiedEmailShare: row.withEmail
        ? Number(((row.unverifiedEmails / row.withEmail) * 100).toFixed(1))
        : null,
      gapScore: coverageGapScore(row),
    }))
    .sort((a, b) => b.listings - a.listings)
    .slice(0, limit);
}
