#!/usr/bin/env node
// Regenerate every national-directory artefact and reseed the database in one run,
// then verify that JSON, CSV, SQL and the database hold the same rows.
//
//   node scripts/directory-sync.mjs                 # build -> enrich -> build -> seed -> verify
//   node scripts/directory-sync.mjs --skip-enrich    # rebuild + reseed from what is already on disk
//   node scripts/directory-sync.mjs --verify-only    # only compare the four sources
//   node scripts/directory-sync.mjs --remote         # seed the remote D1 (needs wrangler config)
//   node scripts/directory-sync.mjs --db=./data/other.sqlite
//   node scripts/directory-sync.mjs --no-seed         # rebuild + verify, without reseeding the database
//   node scripts/directory-sync.mjs --allow-shrink    # permit a deliberate drop of more than 10%
//
// --remote targets the Wrangler D1, needs wrangler.jsonc and cannot be combined with
// --db; it fails before any work when that config is absent.
//
// Database target, in order: --db, the Wrangler D1 when wrangler.jsonc exists, the one
// local D1 file that already contains bookstore_directory, otherwise data/directory.sqlite
// (created on demand). More than one local D1 candidate is an error, not a guess.
//
// Verification hashes every exported column for every row in each source, so an edit to
// a city, postcode or opening time fails the run, not just a changed count.
// Missing SQL or D1 support is a failure; there is no "agree" without all four.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EXPORTED_FIELDS, directoryDigest } from "./lib/directory.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = join(ROOT, "data");
const JSON_PATH = join(DATA_DIR, "us-bookstores.json");
const CSV_PATH = join(DATA_DIR, "us-bookstores.csv");
const SQL_PATH = join(DATA_DIR, "us-bookstores.sql");
const REPORT_PATH = join(DATA_DIR, "us-bookstores-report.md");
const MIGRATION_PATH = join(ROOT, "migrations", "0005_bookstore_directory.sql");
const STANDALONE_DB = join(DATA_DIR, "directory.sqlite");

const ROW_QUERY =
  "SELECT " +
  EXPORTED_FIELDS.map(({ key, column }) => {
    if (key === "lat" || key === "lon") return column;
    if (key === "isIndie") return `COALESCE(${column}, 1) AS ${column}`;
    return `COALESCE(${column}, '') AS ${column}`;
  }).join(", ") +
  " FROM bookstore_directory ORDER BY id;";

const argv = process.argv.slice(2);
const flag = (name) => {
  const inline = argv.find((argument) => argument.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  const index = argv.indexOf(`--${name}`);
  if (index === -1) return null;
  const value = argv[index + 1];
  return value && !value.startsWith("--") ? value : true;
};
const has = (name) => argv.includes(`--${name}`);

const skipEnrich = has("skip-enrich");
const verifyOnly = has("verify-only");
const skipSeed = has("no-seed");
const remote = has("remote");
const dbPath = flag("db");
const limit = flag("limit");
const concurrency = flag("concurrency");
const delay = flag("delay");
const allowShrink = has("allow-shrink");
if (dbPath === true) die("--db needs a path, for example --db=data/directory.sqlite.");
for (const [name, value] of [
  ["limit", limit],
  ["concurrency", concurrency],
  ["delay", delay],
]) {
  if (value === true) die(`--${name} needs a number.`);
}

// node:sqlite ships with Node 22.5+; the sqlite3 CLI is only a fallback.
let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import("node:sqlite"));
} catch {
  DatabaseSync = null;
}

function die(message) {
  console.error(message);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: options.capture ? "pipe" : "inherit",
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) die(`Could not run ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    console.error(`\n${command} ${args.join(" ")} failed (exit ${result.status ?? "signal"}).`);
    process.exit(result.status || 1);
  }
  return result.stdout ?? "";
}

function step(title) {
  console.log(`\n== ${title} ==`);
}

function wranglerConfig() {
  for (const name of ["wrangler.jsonc", "wrangler.json", "wrangler.toml"]) {
    if (existsSync(join(ROOT, name))) return join(ROOT, name);
  }
  return null;
}

function wrangler() {
  const local = join(ROOT, "node_modules", ".bin", "wrangler");
  if (existsSync(local)) return [local, []];
  return ["npx", ["--no-install", "wrangler"]];
}

function runWrangler(args) {
  const [command, prefix] = wrangler();
  return run(command, [...prefix, ...args]);
}

function runWranglerCapture(args) {
  const [command, prefix] = wrangler();
  return run(command, [...prefix, ...args], { capture: true });
}

function queryRows(file, sql) {
  if (!DatabaseSync && spawnSync("sqlite3", ["--version"]).status !== 0) {
    throw new Error(
      "No SQLite runtime found: use Node 22.5+ (node:sqlite) or install the sqlite3 CLI.",
    );
  }
  if (DatabaseSync) {
    const db = new DatabaseSync(file);
    try {
      return db.prepare(sql).all();
    } finally {
      db.close();
    }
  }
  const result = spawnSync("sqlite3", ["-json", file, sql], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr.trim() || `sqlite3 exited ${result.status}`);
  return JSON.parse(result.stdout || "[]");
}

function execSql(file, sql) {
  if (!DatabaseSync && spawnSync("sqlite3", ["--version"]).status !== 0) {
    throw new Error(
      "No SQLite runtime found: use Node 22.5+ (node:sqlite) or install the sqlite3 CLI.",
    );
  }
  if (DatabaseSync) {
    const db = new DatabaseSync(file);
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
    return;
  }
  const result = spawnSync("sqlite3", [file], { input: sql, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr.trim() || `sqlite3 exited ${result.status}`);
}

function hasTable(file) {
  try {
    const rows = queryRows(
      file,
      "SELECT name FROM sqlite_master WHERE type='table' AND name='bookstore_directory';",
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

function localD1Candidates() {
  const dir = join(ROOT, ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sqlite") && !name.startsWith("metadata"))
    .map((name) => join(dir, name))
    .filter((file) => statSync(file).size > 0 && hasTable(file));
}

function database() {
  if (dbPath && dbPath !== true) return { kind: "sqlite", file: resolve(ROOT, dbPath), label: "sqlite (--db)" };
  if (wranglerConfig()) return { kind: "wrangler", label: `wrangler (${remote ? "remote" : "local"})` };
  const candidates = localD1Candidates();
  if (candidates.length === 1) {
    return { kind: "sqlite", file: candidates[0], label: "local D1" };
  }
  if (candidates.length > 1) {
    die(
      `More than one local D1 database contains bookstore_directory:\n  ${candidates.join(
        "\n  ",
      )}\nPass --db=<path> to choose the one to seed and verify.`,
    );
  }
  return { kind: "sqlite", file: STANDALONE_DB, label: "standalone data/directory.sqlite" };
}

function seedDatabase(target) {
  if (target.kind === "wrangler") {
    const scope = remote ? "--remote" : "--local";
    // The table is generated, so rebuild it to pick up schema changes instead of
    // trying to add columns to an older local copy.
    runWrangler(["d1", "execute", "bookloop", scope, "--yes", "--command", "DROP TABLE IF EXISTS bookstore_directory;"]);
    runWrangler(["d1", "execute", "bookloop", scope, "--yes", "--file=./migrations/0005_bookstore_directory.sql"]);
    runWrangler(["d1", "execute", "bookloop", scope, "--yes", "--file=./data/us-bookstores.sql"]);
    return;
  }
  mkdirSync(dirname(target.file), { recursive: true });
  const sql = `DROP TABLE IF EXISTS bookstore_directory;\n${readFileSync(
    MIGRATION_PATH,
    "utf8",
  )}\n${readFileSync(SQL_PATH, "utf8")}`;
  // One transaction, so a failed reload leaves the previous directory intact
  // instead of an empty table with a partial set of rows.
  execSql(target.file, `BEGIN;\n${sql}\nCOMMIT;`);
}

// SQL and CSV both use the exported snake_case columns; JSON already uses the
// camelCase record shape. One mapper keeps the field list in step with the digest.
function fromTableRow(row) {
  const record = {};
  for (const { key, column } of EXPORTED_FIELDS) {
    const value = row[column];
    if (key === "lat" || key === "lon") record[key] = value ?? null;
    else if (key === "isIndie") record[key] = value ?? 0;
    else record[key] = value ?? "";
  }
  return record;
}

function counts(rows) {
  return {
    total: rows.length,
    indie: rows.filter((row) => Number(row.isIndie) === 1).length,
    emails: rows.filter((row) => row.email).length,
  };
}

function byStateCounts(records) {
  const map = new Map();
  for (const record of records) {
    const key = record.state || "??";
    if (!map.has(key)) map.set(key, { total: 0, indie: 0, website: 0, email: 0, city: 0 });
    const entry = map.get(key);
    entry.total += 1;
    if (record.city) entry.city += 1;
    if (Number(record.isIndie) === 1) entry.indie += 1;
    if (record.website) entry.website += 1;
    if (record.email) entry.email += 1;
  }
  return map;
}

// The report's summary and state table are part of the guarantee, not decoration.
function reportSummary(report) {
  const patterns = {
    total: /Bookshops: \*\*(\d+)\*\* \(\d+ independent, \d+ chain\)/,
    indie: /Bookshops: \*\*\d+\*\* \((\d+) independent, \d+ chain\)/,
    chain: /Bookshops: \*\*\d+\*\* \(\d+ independent, (\d+) chain\)/,
    city: /With a city: (\d+)/,
    website: /With a website: (\d+)/,
    phone: /With a phone[^:]*: (\d+)/,
    email: /With an email[^:]*: (\d+)/,
    siteFound: /Email found on the shop's own site[^:]*: (\d+)/,
    datasetEmail: /Email supplied by Overture Maps Places: (\d+)/,
    osmEmail: /Email from OSM tags: (\d+)/,
    unknownEmail: /Email with no recorded source: (\d+)/,
    osm: /Sourced from OpenStreetMap: (\d+)/,
    overture: /Sourced from Overture Maps Places: (\d+)/,
    both: /Listed in both sources: (\d+)/,
    overtureOnly: /Overture-only records[^:]*: (\d+)/,
    social: /With a social profile[^:]*: (\d+)/,
    reachable: /Reachable somehow[^:]*: (\d+)/,
    hours: /With opening hours: (\d+)/,
    merged: /Duplicate listings merged: (\d+)/,
  };
  const values = {};
  for (const [key, pattern] of Object.entries(patterns)) {
    const match = report.match(pattern);
    if (!match) return null;
    values[key] = Number(match[1]);
  }
  return values;
}

// A hand-edited or stale row fails the run just like a changed CSV cell.
function reportStateRows(report) {
  const start = report.indexOf("## By state");
  if (start === -1) return null;
  const rows = [];
  let headerSeen = false;
  for (const line of report.slice(start).split("\n")) {
    if (!line.startsWith("|")) {
      if (rows.length) break;
      continue;
    }
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (!headerSeen) {
      headerSeen = true;
      continue;
    }
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue;
    rows.push(cells);
  }
  return rows;
}

function csvRows() {
  const text = readFileSync(CSV_PATH, "utf8");
  const rows = [];
  let field = "";
  let row = [];
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  if (!header) return [];
  const columns = header.map((name) => name.trim());
  return body.map((cells) =>
    Object.fromEntries(columns.map((name, index) => [name, cells[index] ?? ""])),
  );
}

function sqlRows() {
  const target = join(tmpdir(), `bookloop-verify-${process.pid}-${Date.now()}.sqlite`);
  try {
    execSql(target, `${readFileSync(MIGRATION_PATH, "utf8")}\n${readFileSync(SQL_PATH, "utf8")}`);
    return queryRows(target, ROW_QUERY);
  } finally {
    try {
      unlinkSync(target);
    } catch {
      // Leaving a scratch file in the temp directory is harmless.
    }
  }
}

function wranglerRows(sql) {
  const output = runWranglerCapture([
    "d1",
    "execute",
    "bookloop",
    remote ? "--remote" : "--local",
    "--json",
    "--command",
    sql,
  ]);
  let parsed;
  try {
    parsed = JSON.parse(output.trim());
  } catch {
    throw new Error("Could not parse the Wrangler JSON output; run the query by hand to inspect it.");
  }
  const rows = Array.isArray(parsed)
    ? parsed.flatMap((entry) => entry.results ?? [])
    : Array.isArray(parsed?.results)
      ? parsed.results
      : null;
  if (!rows) throw new Error("Wrangler returned an unexpected JSON shape for the verification query.");
  return rows;
}

// Existing row count, used to refuse a seed that would wipe most of the table.
function rowCount(target) {
  if (target.kind === "wrangler") {
    const exists = wranglerRows(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='bookstore_directory';",
    );
    if (!exists.length) return 0;
    return Number(wranglerRows("SELECT COUNT(*) AS n FROM bookstore_directory;")[0]?.n ?? 0);
  }
  if (!existsSync(target.file) || !hasTable(target.file)) return 0;
  return Number(queryRows(target.file, "SELECT COUNT(*) AS n FROM bookstore_directory;")[0]?.n ?? 0);
}

function d1Rows(target) {
  if (target.kind === "wrangler") return wranglerRows(ROW_QUERY);
  if (!existsSync(target.file)) {
    throw new Error(`No database at ${target.file}; run without --verify-only to create and seed it.`);
  }
  return queryRows(target.file, ROW_QUERY);
}

function format(value) {
  return `${value.total.toLocaleString("en-US")} rows | ${value.indie.toLocaleString(
    "en-US",
  )} indie | ${value.emails.toLocaleString("en-US")} emails`;
}

if (!existsSync(JSON_PATH)) {
  die(`Nothing to verify: ${JSON_PATH} is missing. Run the harvest and build first.`);
}
if (remote && dbPath) {
  die("--remote targets the Wrangler D1 and cannot be combined with --db. Drop one of them.");
}
if (remote && !wranglerConfig()) {
  die(
    "--remote needs a Wrangler config (the application backend), which this checkout does not have. " +
      "Run without --remote to seed the local database.",
  );
}

const buildArgs = ["scripts/build-directory.mjs"];
if (allowShrink) buildArgs.push("--allow-shrink");

if (!verifyOnly) {
  step("Build from the current harvest");
  run(process.execPath, buildArgs);

  if (!skipEnrich) {
    step("Enrich contacts (public business pages only, resumable)");
    const args = ["scripts/enrich-contacts.mjs"];
    if (limit && limit !== true) args.push(`--limit=${limit}`);
    if (concurrency && concurrency !== true) args.push(`--concurrency=${concurrency}`);
    if (delay && delay !== true) args.push(`--delay=${delay}`);
    run(process.execPath, args);

    step("Rebuild so every artefact includes the enrichment");
    run(process.execPath, buildArgs);
  }

  if (!skipSeed) {
    step("Reseed the database");
    const target = database();
    let existing = 0;
    try {
      existing = rowCount(target);
    } catch (error) {
      die(`Could not read ${target.label} before seeding: ${error.message}`);
    }
    let incoming = 0;
    try {
      incoming = JSON.parse(readFileSync(JSON_PATH, "utf8")).length;
    } catch (error) {
      die(`Could not read ${JSON_PATH} before seeding: ${error.message}`);
    }
    // A partial harvest (say, one state file) must not silently replace a
    // complete directory with a fraction of it.
    if (existing > 0 && incoming < existing * 0.9 && !allowShrink) {
      die(
        `Refusing to replace ${existing.toLocaleString("en-US")} rows with ${incoming.toLocaleString(
          "en-US",
        )} rows: the harvest looks incomplete. Re-run the harvest, or pass --allow-shrink if the drop is intended.`,
      );
    }
    try {
      seedDatabase(target);
    } catch (error) {
      die(`Could not seed ${target.label}: ${error.message}`);
    }
    console.log(`Loaded data/us-bookstores.sql into ${target.label}.`);
  }
}

step("Verify the four sources");
const target = database();
let jsonRecords;
let csvRecords;
try {
  jsonRecords = JSON.parse(readFileSync(JSON_PATH, "utf8"));
} catch (error) {
  die(`Could not read ${JSON_PATH}: ${error.message}`);
}
try {
  csvRecords = csvRows().map(fromTableRow);
} catch (error) {
  die(`Could not read ${CSV_PATH}: ${error.message}`);
}
let sqlRecords;
let d1Records;
try {
  sqlRecords = sqlRows().map(fromTableRow);
} catch (error) {
  die(`SQL verification failed: ${error.message}`);
}
try {
  d1Records = d1Rows(target).map(fromTableRow);
} catch (error) {
  die(`Database verification failed (${target.label}): ${error.message}`);
}

const sources = [
  ["JSON", directoryDigest(jsonRecords), counts(jsonRecords)],
  ["CSV", directoryDigest(csvRecords), counts(csvRecords)],
  ["SQL", directoryDigest(sqlRecords), counts(sqlRecords)],
  ["D1", directoryDigest(d1Records), counts(d1Records)],
];

for (const [name, digest, rows] of sources) {
  console.log(`  ${name.padEnd(4)} ${format(rows)}  ${digest.slice(0, 16)}`);
}
const report = readFileSync(REPORT_PATH, "utf8");
const summary = {
  total: jsonRecords.length,
  indie: jsonRecords.filter((record) => Number(record.isIndie) === 1).length,
  chain: jsonRecords.filter((record) => Number(record.isIndie) !== 1).length,
  city: jsonRecords.filter((record) => record.city).length,
  website: jsonRecords.filter((record) => record.website).length,
  phone: jsonRecords.filter((record) => record.phone).length,
  email: jsonRecords.filter((record) => record.email).length,
  siteFound: jsonRecords.filter(
    (record) => record.emailSource === "homepage" || record.emailSource === "contact-page",
  ).length,
  datasetEmail: jsonRecords.filter((record) => record.emailSource === "overture").length,
  osmEmail: jsonRecords.filter((record) => record.emailSource === "osm").length,
  unknownEmail: jsonRecords.filter(
    (record) =>
      record.email &&
      !["homepage", "contact-page", "overture", "osm"].includes(record.emailSource),
  ).length,
  osm: jsonRecords.filter((record) => String(record.source || "").split("+").includes("osm"))
    .length,
  overture: jsonRecords.filter((record) =>
    String(record.source || "").split("+").includes("overture"),
  ).length,
  both: jsonRecords.filter((record) => {
    const parts = String(record.source || "").split("+");
    return parts.includes("osm") && parts.includes("overture");
  }).length,
  overtureOnly: jsonRecords.filter((record) => {
    const parts = String(record.source || "").split("+");
    return parts.includes("overture") && !parts.includes("osm");
  }).length,
  social: jsonRecords.filter((record) => record.instagram || record.facebook).length,
  reachable: jsonRecords.filter(
    (record) => record.website || record.phone || record.email || record.instagram || record.facebook,
  ).length,
  hours: jsonRecords.filter((record) => record.openingHours).length,
  merged: jsonRecords.reduce(
    (sum, record) => sum + (Number(record.mergedCount) > 1 ? Number(record.mergedCount) - 1 : 0),
    0,
  ),
};
const reportValues = reportSummary(report);
if (!reportValues) {
  die(`Could not read the summary from ${REPORT_PATH}; rebuild it.`);
}
console.log(
  `  Report ${format({ total: summary.total, indie: summary.indie, emails: summary.email })}`,
);
const summaryMismatches = Object.entries(summary).filter(
  ([key, value]) => reportValues[key] !== value,
);
if (summaryMismatches.length) {
  die(
    `\nThe report values differ from the directory: ${summaryMismatches
      .map(([key, value]) => `${key} (${reportValues[key]} vs ${value})`)
      .join(", ")}. Rebuild it.`,
  );
}
const stateCounts = byStateCounts(jsonRecords);
const reportRows = reportStateRows(report);
if (!reportRows) {
  die(`Could not read the by-state table from ${REPORT_PATH}; rebuild it.`);
}
const seenStates = new Set();
for (const cells of reportRows) {
  if (cells.length !== 6) {
    die(`Unexpected row in the report's state table: ${cells.join(" | ")}. Rebuild it.`);
  }
  const [state, total, indie, city, website, email] = cells;
  const row = stateCounts.get(state);
  if (!row) {
    die(`The report lists ${state}, which is not in the directory. Rebuild it.`);
  }
  if (
    Number(total) !== row.total ||
    Number(indie) !== row.indie ||
    Number(city) !== row.city ||
    Number(website) !== row.website ||
    Number(email) !== row.email
  ) {
    die(
      `The report's ${state} row (${total} shops, ${indie} indie, ${city} cities, ${website} websites, ${email} emails) ` +
        `does not match the directory (${row.total}, ${row.indie}, ${row.city}, ${row.website}, ${row.email}). Rebuild it.`,
    );
  }
  if (seenStates.has(state)) {
    die(`The report lists ${state} twice. Rebuild it.`);
  }
  seenStates.add(state);
}
for (const state of stateCounts.keys()) {
  if (!seenStates.has(state)) {
    die(`The report is missing ${state}. Rebuild it.`);
  }
}
const expected = sources[0][1];
const disagree = sources.filter(([, digest]) => digest !== expected);
if (disagree.length) {
  die(
    `\nRow content differs: ${disagree
      .map(([name, digest]) => `${name} hashes ${digest.slice(0, 16)}`)
      .join(", ")} but JSON hashes ${expected.slice(0, 16)}. Inspect what writes a different file, ` +
      "then rebuild and reseed.",
  );
}
console.log(
  `\nAll four sources hold the same ${jsonRecords.length.toLocaleString("en-US")} rows (${target.label}), ` +
    "and the report's summary and state table match.",
);
