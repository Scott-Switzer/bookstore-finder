#!/usr/bin/env node
// Regenerate every national-directory artefact and reseed the database in one run,
// then verify that JSON, CSV, SQL and the database hold the same rows.
//
//   node scripts/directory-sync.mjs                 # build -> enrich -> build -> seed -> verify
//   node scripts/directory-sync.mjs --skip-enrich    # rebuild + reseed from what is already on disk
//   node scripts/directory-sync.mjs --verify-only    # only compare the four sources
//   node scripts/directory-sync.mjs --remote         # seed the remote D1 (needs wrangler config)
//   node scripts/directory-sync.mjs --db=./data/other.sqlite
//   node scripts/directory-sync.mjs --no-seed         # rebuild + verify without touching a database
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
import { directoryDigest } from "./lib/directory.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = join(ROOT, "data");
const JSON_PATH = join(DATA_DIR, "us-bookstores.json");
const CSV_PATH = join(DATA_DIR, "us-bookstores.csv");
const SQL_PATH = join(DATA_DIR, "us-bookstores.sql");
const REPORT_PATH = join(DATA_DIR, "us-bookstores-report.md");
const MIGRATION_PATH = join(ROOT, "migrations", "0005_bookstore_directory.sql");
const STANDALONE_DB = join(DATA_DIR, "directory.sqlite");

const ROW_QUERY =
  "SELECT id, COALESCE(name, '') AS name, COALESCE(city, '') AS city, " +
  "COALESCE(state, '') AS state, COALESCE(postcode, '') AS postcode, " +
  "COALESCE(street, '') AS street, COALESCE(unit, '') AS unit, lat, lon, " +
  "COALESCE(website, '') AS website, COALESCE(phone, '') AS phone, " +
  "COALESCE(email, '') AS email, COALESCE(instagram, '') AS instagram, " +
  "COALESCE(facebook, '') AS facebook, COALESCE(opening_hours, '') AS opening_hours, " +
  "COALESCE(is_indie, 1) AS is_indie, COALESCE(brand, '') AS brand, " +
  "COALESCE(source_url, '') AS source_url, COALESCE(checked_at, '') AS checked_at " +
  "FROM bookstore_directory ORDER BY id;";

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
    // A fresh D1 has no bookstore_directory table, so apply the migration first.
    runWrangler(["d1", "execute", "bookloop", scope, "--yes", "--file=./migrations/0005_bookstore_directory.sql"]);
    runWrangler(["d1", "execute", "bookloop", scope, "--yes", "--file=./data/us-bookstores.sql"]);
    return;
  }
  mkdirSync(dirname(target.file), { recursive: true });
  const sql = `${readFileSync(MIGRATION_PATH, "utf8")}\n${readFileSync(SQL_PATH, "utf8")}`;
  execSql(target.file, sql);
}

// SQL and CSV both use the exported snake_case columns; JSON already uses the
// camelCase record shape. One mapper keeps the field list in step with the digest.
function fromTableRow(row) {
  return {
    id: row.id ?? "",
    name: row.name ?? "",
    city: row.city ?? "",
    state: row.state ?? "",
    postcode: row.postcode ?? "",
    street: row.street ?? "",
    unit: row.unit ?? "",
    lat: row.lat,
    lon: row.lon,
    website: row.website ?? "",
    phone: row.phone ?? "",
    email: row.email ?? "",
    instagram: row.instagram ?? "",
    facebook: row.facebook ?? "",
    openingHours: row.opening_hours ?? "",
    isIndie: row.is_indie ?? 0,
    brand: row.brand ?? "",
    sourceUrl: row.source_url ?? "",
    checkedAt: row.checked_at ?? "",
  };
}

function counts(rows) {
  return {
    total: rows.length,
    indie: rows.filter((row) => Number(row.is_indie ?? row.isIndie) === 1).length,
    emails: rows.filter((row) => row.email).length,
  };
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
  execSql(target, `${readFileSync(MIGRATION_PATH, "utf8")}\n${readFileSync(SQL_PATH, "utf8")}`);
  try {
    return queryRows(target, ROW_QUERY);
  } finally {
    try {
      unlinkSync(target);
    } catch {
      // Leaving a scratch file in the temp directory is harmless.
    }
  }
}

function d1Rows(target) {
  if (target.kind === "wrangler") {
    const output = runWranglerCapture([
      "d1",
      "execute",
      "bookloop",
      remote ? "--remote" : "--local",
      "--json",
      "--command",
      ROW_QUERY,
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

if (!verifyOnly) {
  step("Build from the current harvest");
  run(process.execPath, ["scripts/build-directory.mjs"]);

  if (!skipEnrich) {
    step("Enrich contacts (public business pages only, resumable)");
    const args = ["scripts/enrich-contacts.mjs"];
    if (limit && limit !== true) args.push(`--limit=${limit}`);
    if (concurrency && concurrency !== true) args.push(`--concurrency=${concurrency}`);
    if (delay && delay !== true) args.push(`--delay=${delay}`);
    run(process.execPath, args);

    step("Rebuild so every artefact includes the enrichment");
    run(process.execPath, ["scripts/build-directory.mjs"]);
  }

  if (!skipSeed) {
    step("Reseed the database");
    const target = database();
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
const reportTotal = report.match(/Bookshops: \*\*(\d+)\*\*/);
const reportIndie = report.match(/\*\*\d+\*\* \((\d+) independent/);
const reportEmails = report.match(/With an email[^:]*: (\d+)/);
if (!reportTotal || !reportIndie || !reportEmails) {
  die(`Could not read the totals from ${REPORT_PATH}; rebuild it.`);
}
const reportCounts = {
  total: Number(reportTotal[1]),
  indie: Number(reportIndie[1]),
  emails: Number(reportEmails[1]),
};
console.log(`  Report ${format(reportCounts)}`);
if (
  reportCounts.total !== sources[0][2].total ||
  reportCounts.indie !== sources[0][2].indie ||
  reportCounts.emails !== sources[0][2].emails
) {
  die(
    `\nThe report's totals (${format(reportCounts)}) differ from the rows (${format(
      sources[0][2],
    )}); rebuild it.`,
  );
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
    "and the report's totals match.",
);
