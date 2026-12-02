#!/usr/bin/env node
// Regenerate every national-directory artefact and reseed the database in one run,
// then verify that JSON, CSV, SQL and D1 cannot disagree.
//
//   node scripts/directory-sync.mjs                 # build -> enrich -> build -> seed -> verify
//   node scripts/directory-sync.mjs --skip-enrich    # rebuild + reseed from what is already on disk
//   node scripts/directory-sync.mjs --verify-only    # only compare the four sources
//   node scripts/directory-sync.mjs --remote         # seed the remote D1 (needs wrangler config)
//
// Seeding uses Wrangler when wrangler.jsonc exists. On a checkout without the
// application backend (no Wrangler config) it applies the migration and SQL to the
// local Miniflare D1 file directly, and says so; remote seeding always needs Wrangler.
// Every step prints its real counts and the run exits non-zero when they differ.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = join(ROOT, "data");
const JSON_PATH = join(DATA_DIR, "us-bookstores.json");
const CSV_PATH = join(DATA_DIR, "us-bookstores.csv");
const SQL_PATH = join(DATA_DIR, "us-bookstores.sql");
const MIGRATION_PATH = join(ROOT, "migrations", "0005_bookstore_directory.sql");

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
const skipVerify = has("no-verify");
const remote = has("remote");

const limit = flag("limit");
const concurrency = flag("concurrency");
const delay = flag("delay");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: options.capture ? "pipe" : "inherit",
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    input: options.input,
  });
  if (result.error) {
    console.error(`Could not run ${command}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0 && !options.allowFailure) {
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

function hasSqlite3() {
  return spawnSync("sqlite3", ["--version"]).status === 0;
}

function localD1File() {
  const dir = join(ROOT, ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject");
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sqlite") && !name.startsWith("metadata"))
    .map((name) => join(dir, name))
    .sort((a, b) => statSync(b).size - statSync(a).size);
  if (!files.length) return null;
  if (!hasSqlite3()) return files[0];
  // Prefer the database that already holds the directory table.
  for (const file of files) {
    const probe = spawnSync(
      "sqlite3",
      [file, "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('bookstore_directory','stores') LIMIT 1;"],
      { encoding: "utf8" },
    );
    if (probe.status === 0 && probe.stdout.trim()) return file;
  }
  return files[0];
}

const COUNT_QUERY =
  "SELECT COUNT(*) AS total, COALESCE(SUM(is_indie), 0) AS indie, " +
  "COALESCE(SUM(CASE WHEN email IS NOT NULL THEN 1 ELSE 0 END), 0) AS emails FROM bookstore_directory;";

function parseCounts(rows) {
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row) return null;
  return {
    total: Number(row.total ?? row.TOTAL ?? 0),
    indie: Number(row.indie ?? row.INDIE ?? 0),
    emails: Number(row.emails ?? row.EMAILS ?? 0),
  };
}

function csvCounts() {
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
  if (!header) return null;
  const columns = header.map((name) => name.trim());
  const records = body.map((cells) =>
    Object.fromEntries(columns.map((name, index) => [name, cells[index] ?? ""])),
  );
  return {
    total: records.length,
    indie: records.filter((record) => record.is_indie === "1").length,
    emails: records.filter((record) => record.email).length,
  };
}

function sqlCounts() {
  if (!hasSqlite3()) return null;
  const dir = mkdtempSync(join(tmpdir(), "bookloop-verify-"));
  const file = join(dir, "verify.sqlite");
  const input = `${readFileSync(MIGRATION_PATH, "utf8")}\n${readFileSync(SQL_PATH, "utf8")}`;
  const applied = spawnSync("sqlite3", [file], { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (applied.status !== 0) {
    console.error(`Could not load the SQL into a scratch database: ${applied.stderr.trim()}`);
    process.exit(1);
  }
  const result = spawnSync("sqlite3", ["-json", file, COUNT_QUERY], { encoding: "utf8" });
  if (result.status !== 0) {
    console.error(`Could not query the scratch database: ${result.stderr.trim()}`);
    process.exit(1);
  }
  return parseCounts(JSON.parse(result.stdout || "[]"));
}

function d1Counts() {
  try {
    if (wranglerConfig()) {
      const output = runWranglerCapture([
        "d1",
        "execute",
        "bookloop",
        remote ? "--remote" : "--local",
        "--json",
        "--command",
        COUNT_QUERY,
      ]);
      const parsed = JSON.parse(output.trim());
      const results = Array.isArray(parsed) ? parsed.flatMap((entry) => entry.results ?? []) : [];
      return parseCounts(results);
    }
    const file = localD1File();
    if (!file || !hasSqlite3()) return null;
    const result = spawnSync("sqlite3", ["-json", file, COUNT_QUERY], { encoding: "utf8" });
    if (result.status !== 0) return null;
    return parseCounts(JSON.parse(result.stdout || "[]"));
  } catch (error) {
    console.warn(`D1 check skipped: ${error.message}`);
    return null;
  }
}

function seedDatabase() {
  if (remote && !wranglerConfig()) {
    throw new Error(
      "seeding the remote database needs a wrangler config, which this branch does not carry; " +
        "run it after the application backend is merged, or pass no --remote to seed locally",
    );
  }
  if (wranglerConfig()) {
    runWrangler(["d1", "execute", "bookloop", remote ? "--remote" : "--local", "--file=./data/us-bookstores.sql"]);
    return `wrangler (${remote ? "remote" : "local"})`;
  }
  const file = localD1File();
  if (!file || !hasSqlite3()) {
    throw new Error(
      "no wrangler config and no local D1 database: this branch cannot seed the database " +
        "until the application backend (and its D1 binding) is checked out",
    );
  }
  const input = `${readFileSync(MIGRATION_PATH, "utf8")}\n${readFileSync(SQL_PATH, "utf8")}`;
  const result = spawnSync("sqlite3", [file], { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`sqlite3 could not load the rows: ${result.stderr.trim()}`);
  }
  return `sqlite3 fallback (${file.replace(ROOT, ".")})`;
}

function format(counts) {
  return counts
    ? `${counts.total.toLocaleString("en-US")} rows | ${counts.indie.toLocaleString("en-US")} indie | ${counts.emails.toLocaleString("en-US")} emails`
    : "unavailable";
}

if (!existsSync(JSON_PATH)) {
  console.error(`Nothing to verify: ${JSON_PATH} is missing. Run the harvest and build first.`);
  process.exit(1);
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
  }

  step("Rebuild so JSON, CSV, SQL and the report include the enrichment");
  run(process.execPath, ["scripts/build-directory.mjs"]);

  if (!skipSeed) {
    step("Reseed the database");
    const target = seedDatabase();
    console.log(`Loaded data/us-bookstores.sql via ${target}.`);
  }
}

if (skipVerify) process.exit(0);

step("Verify the four sources");
const jsonCounts = JSON.parse(readFileSync(JSON_PATH, "utf8")).reduce(
  (counts, record) => ({
    total: counts.total + 1,
    indie: counts.indie + (record.isIndie === 1 ? 1 : 0),
    emails: counts.emails + (record.email ? 1 : 0),
  }),
  { total: 0, indie: 0, emails: 0 },
);
const fromCsv = csvCounts();
const fromSql = sqlCounts();
const fromD1 = d1Counts();

console.log(`  JSON ${format(jsonCounts)}`);
console.log(`  CSV  ${format(fromCsv)}`);
console.log(`  SQL  ${format(fromSql)}`);
console.log(`  D1   ${format(fromD1)} (${remote ? "remote" : "local"})`);

const sources = [
  ["CSV", fromCsv],
  ["SQL", fromSql],
  ["D1", fromD1],
].filter(([, counts]) => counts);

const disagree = sources.filter(
  ([, counts]) =>
    counts.total !== jsonCounts.total || counts.indie !== jsonCounts.indie || counts.emails !== jsonCounts.emails,
);

if (disagree.length) {
  console.error(
    `\nMismatch: JSON says ${format(jsonCounts)}, but ${disagree
      .map(([name, counts]) => `${name} says ${format(counts)}`)
      .join(", ")}.`,
  );
  process.exit(1);
}

console.log(
  fromD1
    ? "\nAll four sources agree."
    : "\nJSON, CSV and SQL agree; D1 was not available to check (seed it and re-run --verify-only).",
);
