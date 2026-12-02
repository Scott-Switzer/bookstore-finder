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
import { parseOutreachLog, toCsv, writeFileAtomic } from "./lib/directory.mjs";

const JSON_PATH = "data/us-bookstores.json";
const LOG_PATH = "data/outreach-log.csv";
const BATCH_PATH = "data/outreach-batch.csv";

const args = process.argv.slice(2);
// Accept both --name=value and --name value; a bare flag is rejected below.
const flag = (name) => {
  const inline = args.find((arg) => arg.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  if (index === -1) return null;
  const value = args[index + 1];
  return value && !value.startsWith("--") ? value : true;
};
const has = (name) => args.includes(`--${name}`);
const rawLimit = flag("limit");
if (rawLimit === true) {
  console.error("--limit needs a positive number of shops.");
  process.exit(1);
}
const requestedLimit = rawLimit === null ? 25 : Number(rawLimit);
if (!Number.isFinite(requestedLimit) || requestedLimit < 1) {
  console.error("--limit must be a positive number of shops.");
  process.exit(1);
}
const LIMIT = Math.min(500, Math.floor(requestedLimit));
const rawState = flag("state");
if (rawState === true) {
  console.error("--state needs a two-letter code, for example --state=NY.");
  process.exit(1);
}
const STATE = rawState?.toUpperCase();
const DRY_RUN = has("dry-run");

const COLUMNS = [
  ["name", "name"],
  ["city", "city"],
  ["state", "state"],
  ["email", "email"],
  ["website", "website"],
  ["phone", "phone"],
  ["instagram", "instagram"],
  ["enrichedAt", "enriched_at"],
  ["id", "source_id"],
  ["sourceUrl", "source_url"],
].map(([key, label]) => ({ key, label }));

function main() {
  if (!existsSync(JSON_PATH)) throw new Error(`Missing ${JSON_PATH}. Run: node scripts/build-directory.mjs`);
  const records = JSON.parse(readFileSync(JSON_PATH, "utf8"));
  // The log is the suppression list by shop id and by email, so two branches that
  // share an inbox are not emailed twice. A `released` batch frees its shops again.
  const seen = parseOutreachLog(existsSync(LOG_PATH) ? readFileSync(LOG_PATH, "utf8") : "");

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
    writeFileAtomic(BATCH_PATH, toCsv(batch, COLUMNS));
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
