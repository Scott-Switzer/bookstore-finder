#!/usr/bin/env node
// Build the next outreach batch from the enriched directory.
//
// The log (data/outreach-log.csv) is the suppression list: any id already in it is
// never selected again, whatever its status. Mark rows as contacted / replied /
// bounced / unsubscribed by editing the status column; an unsubscribed shop is
// suppressed for good.
//
//   node scripts/outreach-batch.mjs --limit=25
//   node scripts/outreach-batch.mjs --state=NY --limit=40
//   node scripts/outreach-batch.mjs --dry-run
//
// Nothing is sent. The batch is a CSV to paste into the sender you choose.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { toCsv } from "./lib/directory.mjs";

const JSON_PATH = "data/us-bookstores.json";
const LOG_PATH = "data/outreach-log.csv";
const BATCH_PATH = "data/outreach-batch.csv";

const args = process.argv.slice(2);
const flag = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
const has = (name) => args.includes(`--${name}`);
const requestedLimit = Number(flag("limit") ?? 25);
const LIMIT = Number.isFinite(requestedLimit) && requestedLimit >= 1 ? Math.min(500, Math.floor(requestedLimit)) : 25;
const STATE = flag("state")?.toUpperCase();
const DRY_RUN = has("dry-run");

const COLUMNS = [
  ["name", "name"],
  ["city", "city"],
  ["state", "state"],
  ["email", "email"],
  ["website", "website"],
  ["phone", "phone"],
  ["instagram", "instagram"],
  ["id", "source_id"],
  ["sourceUrl", "source_url"],
].map(([key, label]) => ({ key, label }));

// The log is the suppression list by shop id and by email, so two branches that
// share an inbox are not emailed twice. Columns are id,status,queued_at,email,name:
// name is last because it may contain commas.
function logged() {
  const ids = new Set();
  const emails = new Set();
  if (!existsSync(LOG_PATH)) return { ids, emails };
  const lines = readFileSync(LOG_PATH, "utf8").split(/\r?\n/).filter(Boolean);
  if (!lines.length) return { ids, emails };
  const start = lines[0].toLowerCase().startsWith("id,") ? 1 : 0;
  for (const line of lines.slice(start)) {
    const fields = line.split(",");
    const id = (fields[0] || "").replace(/^"|"$/g, "");
    const email = (fields[3] || "").replace(/^"|"$/g, "").toLowerCase();
    if (id) ids.add(id);
    if (email) emails.add(email);
  }
  return { ids, emails };
}

function main() {
  if (!existsSync(JSON_PATH)) throw new Error(`Missing ${JSON_PATH}. Run: npm run directory:build`);
  const records = JSON.parse(readFileSync(JSON_PATH, "utf8"));
  const seen = logged();

  const eligible = records
    .filter(
      (record) =>
        record.isIndie === 1 &&
        record.email &&
        !seen.ids.has(record.id) &&
        !seen.emails.has(record.email.toLowerCase()),
    )
    .filter((record) => !STATE || record.state === STATE)
    .sort(
      (a, b) =>
        // Shops with a known state first, then by state, city and name.
        (a.state ? 0 : 1) - (b.state ? 0 : 1) ||
        String(a.state || "").localeCompare(String(b.state || "")) ||
        (a.city ? 0 : 1) - (b.city ? 0 : 1) ||
        String(a.city || "").localeCompare(String(b.city || "")) ||
        a.name.localeCompare(b.name),
    );

  const usedEmails = new Set(seen.emails);
  const batch = [];
  for (const record of eligible) {
    const email = record.email.toLowerCase();
    if (usedEmails.has(email)) continue;
    usedEmails.add(email);
    batch.push(record);
    if (batch.length >= LIMIT) break;
  }
  if (!batch.length) {
    console.log("No eligible shops left. Either enrichment has not run or every contact is logged.");
    return;
  }

  if (!DRY_RUN) {
    writeFileSync(BATCH_PATH, toCsv(batch, COLUMNS));
    if (!existsSync(LOG_PATH)) writeFileSync(LOG_PATH, "id,status,queued_at,email,name\r\n");
    const today = new Date().toISOString().slice(0, 10);
    const rows = batch.map((record) => ({
      id: record.id,
      status: "queued",
      queued_at: today,
      email: record.email,
      name: record.name,
    }));
    appendFileSync(
      LOG_PATH,
      toCsv(rows, [
        { key: "id", label: "id" },
        { key: "status", label: "status" },
        { key: "queued_at", label: "queued_at" },
        { key: "email", label: "email" },
        { key: "name", label: "name" },
      ]).replace(/^id,status,queued_at,email,name\r\n/, ""),
    );
  }

  const states = [...new Set(batch.map((record) => record.state || "??"))].sort();
  console.log(
    DRY_RUN
      ? `Dry run: ${batch.length} shops would be written; nothing written or logged.`
      : `Batch: ${batch.length} shops -> ${BATCH_PATH}`,
  );
  console.log(`States in batch: ${states.join(", ")}`);
  console.log(`${eligible.length - batch.length} more eligible shops remain${STATE ? ` in ${STATE}` : ""}.`);
  if (!DRY_RUN) console.log(`Log: ${LOG_PATH}`);
  console.log("Send from a domain with SPF, DKIM and DMARC; include a postal address and an opt-out.");
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
