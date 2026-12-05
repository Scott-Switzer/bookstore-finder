#!/usr/bin/env node
// Import a bookstore list the project is allowed to use.
//
// This is the lawful path for the sources OSM and Overture miss: a regional
// bookseller association's opt-in member list, a partner export, or a shop's own
// submission. The importer refuses to guess: it records the source URL, the
// licence or permission note, and when the rows were checked, and it writes a
// review CSV beside the data.
//
//   node scripts/import-source.mjs \
//     --file=/path/to/caliba-members.csv \
//     --name=caliba \
//     --label="CALIBA member directory" \
//     --source-url=https://www.caliba.org/members \
//     --license="Member list supplied by CALIBA for this pilot, 2026-12-04" \
//     --geocode
//
//   node scripts/import-source.mjs --file=shops.json --name=submissions \
//     --license="Shop submissions, permission to list" --dry-run
//
// CSV columns are matched by common aliases (name, address/street, city, state,
// zip, lat, lon, website, phone, email, instagram, facebook, hours, description,
// is_indie, source_url, id). A JSON file can be an array or an object with a
// records/items/shops array.
//
// Output: data/extra-sources/<name>.json (input to build-directory) and
// data/extra-sources/<name>-review.csv (matched, skipped and geocoded rows).
// Nothing is published by this command.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { toCsv, writeFileAtomic } from "./lib/directory.mjs";
import {
  geocodeBatch,
  normalizeSourceRecord,
  parseSourceFile,
  sourceSlug,
} from "./lib/sources.mjs";

const OUT_DIR = "data/extra-sources";
const args = process.argv.slice(2);
const flag = (name) => {
  const inline = args.find((arg) => arg.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  if (index === -1) return null;
  const value = args[index + 1];
  return value && !value.startsWith("--") ? value : true;
};
const has = (name) => args.includes(`--${name}`);

const file = flag("file");
const rawName = flag("name");
const license = flag("license");
for (const [name, value] of [
  ["file", file],
  ["name", rawName],
  ["license", license],
]) {
  if (!value || value === true) {
    console.error(
      `--${name} is required. ` +
        (name === "license"
          ? "Record where the list came from and what permission covers it."
          : name === "file"
            ? "Point at a CSV or JSON export."
            : "Use a short slug such as caliba."),
    );
    process.exit(1);
  }
}

let source;
try {
  source = sourceSlug(rawName);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const label = flag("label") && flag("label") !== true ? String(flag("label")) : source;
const sourceUrl = flag("source-url") && flag("source-url") !== true ? String(flag("source-url")) : null;
const checkedAt = flag("checked-at") && flag("checked-at") !== true
  ? String(flag("checked-at"))
  : new Date().toISOString().slice(0, 10);
const format = flag("format") && flag("format") !== true ? String(flag("format")) : null;
const geocode = has("geocode");
const dryRun = has("dry-run");
const force = has("force");
const outPath = resolve(OUT_DIR, `${source}.json`);
const reviewPath = resolve(OUT_DIR, `${source}-review.csv`);

if (!existsSync(file)) {
  console.error(`No file at ${file}.`);
  process.exit(1);
}
if (existsSync(outPath) && !force && !dryRun) {
  console.error(
    `${outPath} already exists. Importing again would replace those records. ` +
      "Use --force after reviewing the new export, or choose a new --name.",
  );
  process.exit(1);
}

const text = readFileSync(file, "utf8");
let rows;
try {
  rows = parseSourceFile(text, { format, label: basename(file) });
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
if (!rows.length) {
  console.error(`${basename(file)} has no rows.`);
  process.exit(1);
}

const meta = { source, sourceUrl, checkedAt };
const normalized = [];
const rejected = [];
for (const [index, row] of rows.entries()) {
  const { record, reason } = normalizeSourceRecord(row, meta);
  if (!record) {
    rejected.push({ index: index + 2, name: String(row.name ?? row.Name ?? ""), reason });
    continue;
  }
  normalized.push({ record, rowIndex: index + 2 });
}

const missingCoordinates = normalized.filter(({ record }) => !Number.isFinite(record.lat));
let geocoded = 0;
let geocodeFailures = [];
if (geocode && missingCoordinates.length) {
  const byId = new Map(normalized.map(({ record }) => [record.id, record]));
  console.log(`Geocoding ${missingCoordinates.length} rows with the U.S. Census batch geocoder...`);
  const { matched, failures } = await geocodeBatch(
    missingCoordinates.map(({ record }) => ({
      id: record.id,
      street: record.street,
      city: record.city,
      state: record.state,
      postcode: record.postcode,
    })),
  );
  for (const [id, value] of matched) {
    const record = byId.get(id);
    if (!record) continue;
    record.lat = value.lat;
    record.lon = value.lon;
    geocoded += 1;
  }
  geocodeFailures = failures;
  console.log(`Geocoder matched ${geocoded} of ${missingCoordinates.length}; ${failures.length} unmatched.`);
}

const usable = [];
const skipped = [];
const seen = new Set();
for (const { record, rowIndex } of normalized) {
  if (!Number.isFinite(record.lat) || !Number.isFinite(record.lon)) {
    skipped.push({
      row: rowIndex,
      name: record.name,
      id: record.id,
      reason: geocode ? "geocode-no-match" : "missing-coordinates",
    });
    continue;
  }
  if (seen.has(record.id)) {
    skipped.push({ row: rowIndex, name: record.name, id: record.id, reason: "duplicate-id" });
    continue;
  }
  seen.add(record.id);
  usable.push(record);
}

const sorted = usable.sort(
  (a, b) =>
    String(a.state || "").localeCompare(String(b.state || "")) ||
    String(a.city || "").localeCompare(String(b.city || "")) ||
    a.name.localeCompare(b.name),
);
const emailCount = sorted.filter((record) => record.email).length;
const websiteCount = sorted.filter((record) => record.website).length;
const duplicateIds = skipped.filter((entry) => entry.reason === "duplicate-id").length;
const reviewRows = [
  ...sorted.map((record) => ({
    status: "imported",
    name: record.name,
    city: record.city,
    state: record.state,
    lat: record.lat,
    lon: record.lon,
    email: record.email,
    website: record.website,
    id: record.id,
    reason: "",
  })),
  ...skipped.map((entry) => ({
    status: "skipped",
    name: entry.name,
    city: "",
    state: "",
    lat: "",
    lon: "",
    email: "",
    website: "",
    id: entry.id,
    reason: entry.reason,
  })),
  ...rejected.map((entry) => ({
    status: "rejected",
    name: entry.name,
    city: "",
    state: "",
    lat: "",
    lon: "",
    email: "",
    website: "",
    id: "",
    reason: entry.reason,
  })),
];
const reviewColumns = [
  ["status", "status"],
  ["name", "name"],
  ["city", "city"],
  ["state", "state"],
  ["lat", "lat"],
  ["lon", "lon"],
  ["email", "email"],
  ["website", "website"],
  ["id", "id"],
  ["reason", "reason"],
].map(([key, column]) => ({ key, label: column }));

if (dryRun) {
  console.log(
    `Dry run: ${sorted.length} usable rows, ${skipped.length} skipped, ${rejected.length} rejected. Nothing written.`,
  );
  if (geocodeFailures.length) console.log(`Geocoder failures: ${geocodeFailures.length}`);
  process.exit(0);
}

if (!sorted.length) {
  console.error(
    `No usable rows. ${rejected.length} rejected and ${skipped.length} skipped. ` +
      "Rows need a name plus either US coordinates or a street/city/state for --geocode.",
  );
  process.exit(1);
}

const payload = {
  source,
  label,
  sourceUrl,
  license,
  checkedAt,
  importedAt: new Date().toISOString(),
  input: basename(file),
  attribution:
    "Rows supplied by this source under the licence or permission recorded above. " +
    "Keep the source URL with any published listing.",
  counts: {
    input: rows.length,
    imported: sorted.length,
    skipped: skipped.length,
    rejected: rejected.length,
    duplicateIds,
    geocoded,
    withEmail: emailCount,
    withWebsite: websiteCount,
  },
  records: sorted,
};

mkdirSync(OUT_DIR, { recursive: true });
writeFileAtomic(outPath, `${JSON.stringify(payload, null, 2)}\n`);
writeFileAtomic(reviewPath, toCsv(reviewRows, reviewColumns));

console.log(`Source: ${label} (${source})`);
console.log(
  `Imported ${sorted.length} of ${rows.length} rows | email ${emailCount} | website ${websiteCount}` +
    `${geocoded ? ` | geocoded ${geocoded}` : ""}`,
);
if (skipped.length || rejected.length) {
  console.log(`Skipped ${skipped.length}; rejected ${rejected.length}. See ${reviewPath}.`);
}
if (duplicateIds) {
  console.warn(
    `Warning: ${duplicateIds} rows duplicated an earlier row exactly and were skipped.`,
  );
}
console.log(`Wrote ${outPath}`);
console.log("Next: node scripts/directory-sync.mjs --skip-enrich   # rebuild, reseed and verify");
console.log(
  "Before publishing, confirm the licence still permits combining these rows with OSM/Overture data.",
);
