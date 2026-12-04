#!/usr/bin/env node
// Build the national directory from data/osm-us/US-*.json, the optional
// Overture sidecars and any permitted lists in data/extra-sources/*.json.
//
// Outputs (all gitignored, like data/seed.sql):
//   data/us-bookstores.json   normalised records, deduplicated
//   data/us-bookstores.csv    spreadsheet-friendly
//   data/us-bookstores.sql    upsert into the bookstore_directory table
//   data/us-bookstores-report.md  coverage and contactability summary
//
//   node scripts/build-directory.mjs --allow-shrink   # accept a >10% row drop
//
// Data © OpenStreetMap contributors, ODbL 1.0.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  EXPORTED_FIELDS,
  isChain,
  isUsableEmail,
  loadStateShapes,
  mergeDuplicates,
  normalizeOvertureRecord,
  normalizeUrl,
  parseAddress,
  sqlValue,
  stateForPoint,
  toCsv,
  writeFileAtomic,
} from "./lib/directory.mjs";
import { validateImportedRecord } from "./lib/sources.mjs";

const IN_DIR = "data/osm-us";
const OVERTURE_DIR = "data/overture-us";
const EXTRA_DIR = "data/extra-sources";
const SHAPES_PATH = "data/us-states.geojson";
const has = (name) => process.argv.includes(`--${name}`);
const allowShrink = has("allow-shrink");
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
  const email = isUsableEmail(tags.email || tags["contact:email"])
    ? String(tags.email || tags["contact:email"]).trim().toLowerCase()
    : null;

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
    email,
    instagram: tags["contact:instagram"] || null,
    facebook: tags["contact:facebook"] || null,
    openingHours: tags.opening_hours || null,
    description: tags.description || null,
    brand: tags.brand || tags["brand:wikidata"] || null,
    isIndie: chain ? 0 : 1,
    source: "osm",
    sourceUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
    checkedAt: tags.check_date || null,
    emailSource: email ? "osm" : null,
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
  if (!existsSync(OUT_JSON)) return { map, count: 0 };
  let previous;
  try {
    previous = JSON.parse(readFileSync(OUT_JSON, "utf8"));
  } catch (error) {
    // Silently starting empty would drop every crawled email on the next build
    // and still let verification certify the smaller directory.
    throw new Error(
      `Could not read ${OUT_JSON}: ${error.message}. Fix it, or delete it to rebuild without enrichment.`,
    );
  }
  if (!Array.isArray(previous)) {
    throw new Error(`${OUT_JSON} is not a JSON array; fix it or delete it before rebuilding.`);
  }
  for (const record of previous) {
    if (!record.enrichedAt) continue;
    // Index by every id the record absorbed, so a dedupe that changes which
    // listing is primary does not orphan its scraped contact details.
    for (const id of [record.id, ...(record.mergedIds || [])]) map.set(id, record);
  }
  return { map, count: previous.length };
}

function loadRecords() {
  if (!existsSync(IN_DIR)) {
    throw new Error(`No harvest found at ${IN_DIR}. Run: node scripts/fetch-bookstores.mjs`);
  }
  const files = readdirSync(IN_DIR)
    .filter((file) => /^US-(ALL|[A-Z]{2})\.json$/.test(file))
    // State files first: their state code is authoritative. US-ALL is the
    // fallback for anything the state harvest did not cover.
    .sort((a, b) => {
      if (a === "US-ALL.json") return 1;
      if (b === "US-ALL.json") return -1;
      return a.localeCompare(b);
    });
  if (!files.length) {
    throw new Error(`No harvest files in ${IN_DIR}. Run: node scripts/fetch-bookstores.mjs`);
  }
  // Fewer than 51 state files is a pilot, not a national harvest. On a fresh
  // checkout there is no previous row count to compare against, so check scope.
  const MIN_STATE_FILES = 51;
  if (!allowShrink && !existsSync(`${IN_DIR}/US-ALL.json`) && files.length < MIN_STATE_FILES) {
    throw new Error(
      `Refusing to build a national directory from ${files.length} state file${
        files.length === 1 ? "" : "s"
      } without US-ALL.json. Run the US-wide harvest, fetch the full set with --states, ` +
        "or pass --allow-shrink for a deliberate subset.",
    );
  }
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

  if (!byId.size) {
    throw new Error(`The harvest in ${IN_DIR} contained no usable shop=books records.`);
  }
  return { records: [...byId.values()], files, osmTimestamps };
}

function loadOvertureRecords() {
  if (!existsSync(OVERTURE_DIR)) return { records: [], files: [], releases: [] };
  const files = readdirSync(OVERTURE_DIR)
    .filter((file) => /^US-[A-Z]{2}\.json$/.test(file))
    .sort();
  if (!files.length) return { records: [], files: [], releases: [] };
  const records = [];
  const releases = new Set();
  for (const file of files) {
    let payload;
    try {
      payload = JSON.parse(readFileSync(`${OVERTURE_DIR}/${file}`, "utf8"));
    } catch (error) {
      // A broken sidecar must fail the build, not silently drop every shop in it.
      throw new Error(`Could not read ${OVERTURE_DIR}/${file}: ${error.message}`);
    }
    if (!Array.isArray(payload?.records)) {
      throw new Error(`${OVERTURE_DIR}/${file} has no records array.`);
    }
    if (payload.release) releases.add(String(payload.release));
    for (const raw of payload.records) {
      const record = normalizeOvertureRecord(raw, payload.state, payload.release);
      if (record) records.push(record);
    }
  }
  if (!records.length) {
    throw new Error(`No usable records in ${OVERTURE_DIR}; re-run the Overture harvest.`);
  }
  return { records, files, releases: [...releases].sort() };
}

// Permitted member lists, partner exports and shop submissions. Each file
// records its own licence. The build refuses a file without one: importing a
// list we cannot attribute is how a directory becomes unusable.
function loadExtraSources() {
  if (!existsSync(EXTRA_DIR)) return { records: [], sources: [], skipped: 0 };
  const files = readdirSync(EXTRA_DIR)
    .filter((file) => file.endsWith(".json") && !file.endsWith("-review.json"))
    .sort();
  const records = [];
  const sources = [];
  let skipped = 0;
  for (const file of files) {
    let payload;
    try {
      payload = JSON.parse(readFileSync(`${EXTRA_DIR}/${file}`, "utf8"));
    } catch (error) {
      throw new Error(`Could not read ${EXTRA_DIR}/${file}: ${error.message}`);
    }
    const source = String(payload?.source || "").trim();
    if (!source) throw new Error(`${EXTRA_DIR}/${file} has no source slug.`);
    // A `+` separates sources after a merge, so a slug may not contain one.
    if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(source)) {
      throw new Error(
        `${EXTRA_DIR}/${file} has an invalid source slug (${source}); use lowercase letters, digits and dashes.`,
      );
    }
    if (!Array.isArray(payload?.records)) {
      throw new Error(`${EXTRA_DIR}/${file} has no records array.`);
    }
    if (!payload.license) {
      throw new Error(
        `${EXTRA_DIR}/${file} has no licence or permission note. ` +
          "Re-import it with scripts/import-source.mjs --license=..., or remove the file.",
      );
    }
    let accepted = 0;
    for (const record of payload.records) {
      const reason = validateImportedRecord(record, { source });
      if (reason) {
        skipped += 1;
        continue;
      }
      records.push({
        ...record,
        source,
        sourceUrl: record.sourceUrl || payload.sourceUrl || null,
        emailSource: record.email ? record.emailSource || `source:${source}` : null,
      });
      accepted += 1;
    }
    if (!accepted) throw new Error(`${EXTRA_DIR}/${file} has no valid records.`);
    sources.push({
      source,
      label: payload.label || source,
      license: String(payload.license),
      sourceUrl: payload.sourceUrl || null,
      checkedAt: payload.checkedAt || null,
      records: accepted,
    });
  }
  return { records, sources, skipped };
}

function summarize(records) {
  const total = records.length;
  const indie = records.filter((record) => record.isIndie === 1);
  const withCity = records.filter((record) => record.city).length;
  const withWebsite = records.filter((record) => record.website).length;
  const withPhone = records.filter((record) => record.phone).length;
  const withEmail = records.filter((record) => record.email).length;
  const withSocial = records.filter((record) => record.instagram || record.facebook).length;
  const withAnyContact = records.filter(
    (record) => record.website || record.phone || record.email || record.instagram || record.facebook,
  ).length;
  const withHours = records.filter((record) => record.openingHours).length;
  // A dataset email is not a site-verified one; keep the two counts apart.
  const withEnrichedEmail = records.filter(
    (record) => record.emailSource === "homepage" || record.emailSource === "contact-page",
  ).length;
  const withDatasetEmail = records.filter((record) => record.emailSource === "overture").length;
  const withOsmEmail = records.filter((record) => record.emailSource === "osm").length;
  const withUnknownEmail = records.filter(
    (record) =>
      record.email &&
      !["homepage", "contact-page", "overture", "osm"].includes(record.emailSource) &&
      !String(record.emailSource || "").startsWith("source:"),
  ).length;
  const withImportedEmail = records.filter((record) =>
    String(record.emailSource || "").startsWith("source:"),
  ).length;
  const parts = (record) => String(record.source || "").split("+");
  const withOsm = records.filter((record) => parts(record).includes("osm")).length;
  const withOverture = records.filter((record) => parts(record).includes("overture")).length;
  const both = records.filter(
    (record) => parts(record).includes("osm") && parts(record).includes("overture"),
  ).length;
  const overtureOnly = records.filter(
    (record) => parts(record).includes("overture") && !parts(record).includes("osm"),
  ).length;
  const withExtra = records.filter((record) =>
    parts(record).some((part) => part !== "osm" && part !== "overture"),
  ).length;
  const extraOnly = records.filter((record) => {
    const sourceParts = parts(record);
    return (
      sourceParts.length > 0 &&
      !sourceParts.includes("osm") &&
      !sourceParts.includes("overture")
    );
  }).length;
  return {
    total,
    indie: indie.length,
    withCity,
    withWebsite,
    withPhone,
    withEmail,
    withEnrichedEmail,
    withDatasetEmail,
    withOsmEmail,
    withUnknownEmail,
    withImportedEmail,
    withSocial,
    withAnyContact,
    withHours,
    withOsm,
    withOverture,
    both,
    overtureOnly,
    withExtra,
    extraOnly,
  };
}

function byState(records) {
  const map = new Map();
  for (const record of records) {
    const key = record.state || "??";
    if (!map.has(key)) map.set(key, { state: key, total: 0, indie: 0, email: 0, website: 0, city: 0 });
    const entry = map.get(key);
    entry.total += 1;
    if (record.city) entry.city += 1;
    if (record.isIndie === 1) entry.indie += 1;
    if (record.email) entry.email += 1;
    if (record.website) entry.website += 1;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

function percent(part, whole) {
  return whole ? `${((part / whole) * 100).toFixed(0)}%` : "0%";
}

function buildReport({
  records,
  summary,
  mergedCount,
  stateRows,
  osmFiles,
  overtureFiles,
  overtureReleases,
  osmTimestamps,
  extraSources = [],
}) {
  const totalFiles = osmFiles.length + overtureFiles.length;
  const lines = [
    "# US bookstore directory — coverage report",
    "",
    `Generated ${new Date().toISOString()} from ${totalFiles} harvest file${totalFiles === 1 ? "" : "s"} (${osmFiles.length} OpenStreetMap, ${overtureFiles.length} Overture Maps Places)` +
      `${extraSources.length ? ` and ${extraSources.length} supplemental source file${extraSources.length === 1 ? "" : "s"}` : ""}.`,
    "",
    "This is **OpenStreetMap and Overture Maps Places coverage**, not a census of every US bookshop.",
    "Overture-only rows come from a lean extract with no street address, phone or social fields;",
    "most have a city and all have a state, but they have not been checked against the shop.",
    "Stores missing from both datasets, association members that are not mapped, and shops not",
    "categorized as a bookstore are absent. The ABA member directory is the next source to add.",
    "",
    "OpenStreetMap data © OpenStreetMap contributors, ODbL 1.0. Overture Maps Places is",
    "CDLA-Permissive 2.0 for Meta/Microsoft records and Apache-2.0 for Foursquare records;",
    "a published database that combines both must stay ODbL. Supplemental sources keep their",
    "own terms and are listed with their licence below. Do not scrape Google Maps or Yelp.",
    "",
    "## Totals",
    "",
    `- Bookshops: **${summary.total}** (${summary.indie} independent, ${summary.total - summary.indie} chain)`,
    `- Sourced from OpenStreetMap: ${summary.withOsm}`,
    `- Sourced from Overture Maps Places: ${summary.withOverture}`,
    `- Listed in both sources: ${summary.both}`,
    `- Overture-only records (not yet matched to OSM): ${summary.overtureOnly}`,
    `- Sourced from a supplemental directory: ${summary.withExtra}`,
    `- Supplemental-only records (not matched to OSM or Overture): ${summary.extraOnly}`,
    `- With a city: ${summary.withCity} (${percent(summary.withCity, summary.total)})`,
    `- With a website: ${summary.withWebsite} (${percent(summary.withWebsite, summary.total)})`,
    `- With a phone (OSM or site-enriched; lean Overture rows omit phones): ${summary.withPhone} (${percent(summary.withPhone, summary.total)})`,
    `- With an email (OSM, a licensed dataset, or the shop's own site): ${summary.withEmail} (${percent(summary.withEmail, summary.total)})`,
    `- Email found on the shop's own site (not human-confirmed): ${summary.withEnrichedEmail}`,
    `- Email supplied by Overture Maps Places: ${summary.withDatasetEmail}`,
    `- Email supplied by a supplemental directory: ${summary.withImportedEmail}`,
    `- Email from OSM tags: ${summary.withOsmEmail}`,
    `- Email with no recorded source: ${summary.withUnknownEmail}`,
    `- With a social profile (OSM or site-enriched; lean Overture rows omit socials): ${summary.withSocial} (${percent(summary.withSocial, summary.total)})`,
    `- Reachable somehow (web, phone, email, social): ${summary.withAnyContact} (${percent(summary.withAnyContact, summary.total)})`,
    `- With opening hours: ${summary.withHours} (${percent(summary.withHours, summary.total)})`,
    `- Duplicate listings merged: ${mergedCount}`,
    "",
    `Overture release: ${overtureReleases.length ? overtureReleases.join(", ") : "none harvested"}.`,
    "",
    "## Supplemental sources",
    "",
    ...(extraSources.length
      ? [
          "| Source | Label | Rows | Last checked | Licence / permission |",
          "| --- | --- | ---: | --- | --- |",
          ...extraSources.map(
            (source) =>
              `| ${source.source} | ${source.label} | ${source.records} | ${source.checkedAt || "—"} | ${String(source.license).replace(/\|/g, "\\|")} |`,
          ),
          "",
          "Supplemental rows keep the source slug in `source` and `email_source` (`source:<slug>`).",
          "Combining a supplemental list with OSM data can make the combined database an ODbL",
          "derivative; confirm the terms before publishing.",
          "",
        ]
      : [
          "None imported. Use `node scripts/import-source.mjs` for a permitted member list,",
          "partner export or shop submission file.",
          "",
        ]),
    "## By state",
    "",
    "| State | Shops | Independent | City | Website | Email |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...stateRows.map(
      (row) =>
        `| ${row.state} | ${row.total} | ${row.indie} | ${row.city} | ${row.website} | ${row.email} |`,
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
    "enriched_at",
    "email_source",
    "imported_at",
  ];
  const lines = [
    "-- Generated by scripts/build-directory.mjs from data/osm-us/*.json,",
    "-- data/overture-us/*.json and permitted lists in data/extra-sources/*.json.",
    "-- Bookshop data © OpenStreetMap contributors, ODbL 1.0; see the coverage report for",
    "-- the Overture and supplemental-source licences.",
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
      record.enrichedAt,
      record.emailSource,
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

const CSV_COLUMNS = EXPORTED_FIELDS.map(({ key, column }) => ({ key, label: column }));

function main() {
  const osm = loadRecords();
  const overture = loadOvertureRecords();
  const extra = loadExtraSources();
  const deduped = mergeDuplicates([...osm.records, ...overture.records, ...extra.records]);
  const enrichment = loadEnrichment();
  let mergedEnrichment = 0;
  let staleEnrichment = 0;
  for (const record of deduped.records) {
    const previous = enrichment.map.get(record.id);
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
    // A status or source is not evidence of an email: drop the claim when the
    // address itself is gone, instead of exporting a row that says email-found.
    if (record.emailSource && !record.email) record.emailSource = null;
    if (!record.email && record.enrichmentStatus === "email-found") {
      record.enrichmentStatus = "no-email";
    }
  }
  const sorted = deduped.records.sort(
    (a, b) =>
      String(a.state || "").localeCompare(String(b.state || "")) ||
      String(a.city || "").localeCompare(String(b.city || "")) ||
      a.name.localeCompare(b.name),
  );
  // Refuse before writing anything: a one-state harvest left on disk must not
  // replace the national files with a fraction of their rows.
  if (!allowShrink && enrichment.count > 0 && sorted.length < enrichment.count * 0.9) {
    throw new Error(
      `Refusing to shrink the directory from ${enrichment.count.toLocaleString("en-US")} to ` +
        `${sorted.length.toLocaleString("en-US")} rows: the harvest looks incomplete. Re-run the ` +
        "harvest, or pass --allow-shrink if the drop is intended.",
    );
  }
  const summary = summarize(sorted);
  const stateRows = byState(sorted);

  writeFileAtomic(OUT_JSON, `${JSON.stringify(sorted, null, 2)}\n`);
  writeFileAtomic(OUT_CSV, toCsv(sorted, CSV_COLUMNS));
  writeFileAtomic(OUT_SQL, buildSql(sorted));
  writeFileAtomic(
    OUT_REPORT,
    buildReport({
      records: sorted,
      summary,
      mergedCount: deduped.mergedCount,
      stateRows,
      osmFiles: osm.files,
      overtureFiles: overture.files,
      overtureReleases: overture.releases,
      osmTimestamps: osm.osmTimestamps,
      extraSources: extra.sources,
    }),
  );

  console.log(
    `Harvest files: ${osm.files.length} OpenStreetMap${overture.files.length ? `, ${overture.files.length} Overture` : ""}` +
      `${extra.sources.length ? `, ${extra.sources.length} supplemental` : ""}`,
  );
  console.log(
    `Bookshops: ${summary.total} (${summary.indie} indie) | website ${summary.withWebsite} | phone ${summary.withPhone} | email ${summary.withEmail} | social ${summary.withSocial}`,
  );
  console.log(
    `Sources: OSM ${summary.withOsm} | Overture ${summary.withOverture} | both ${summary.both}` +
      `${extra.records.length ? ` | supplemental ${summary.withExtra} (${summary.extraOnly} only)` : ""}`,
  );
  if (extra.skipped) console.log(`Warning: skipped ${extra.skipped} invalid supplemental rows`);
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
