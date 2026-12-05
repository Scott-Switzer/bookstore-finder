#!/usr/bin/env node
// Export a reviewable slice for the three data-backed launch markets.
// The full directory stays gitignored; this small CSV is the fixture a
// reviewer can inspect without rerunning the Overture harvest.

import { readFileSync, writeFileSync } from "node:fs";
import { normalizeName, toCsv } from "./lib/directory.mjs";

// Key on a normalized city so `seattle` and `Seattle` are the same market.
const CITIES = new Map([
  ["seattle|WA", "Seattle"],
  ["new york|NY", "New York City"],
  ["brooklyn|NY", "New York City"],
  ["bronx|NY", "New York City"],
  ["queens|NY", "New York City"],
  ["staten island|NY", "New York City"],
  ["chicago|IL", "Chicago"],
]);
const marketFor = (record) => CITIES.get(`${normalizeName(record.city)}|${record.state}`) || null;

const columns = [
  { key: "market", label: "market" },
  { key: "name", label: "name" },
  { key: "city", label: "city" },
  { key: "state", label: "state" },
  { key: "website", label: "website" },
  { key: "email", label: "email" },
  { key: "email_source", label: "email_source" },
  { key: "phone", label: "phone" },
  { key: "instagram", label: "instagram" },
  { key: "facebook", label: "facebook" },
  { key: "is_indie", label: "is_indie" },
  { key: "source", label: "source" },
  { key: "source_url", label: "source_url" },
];

const directory = JSON.parse(readFileSync("data/us-bookstores.json", "utf8"));
const rows = directory
  .filter((record) => marketFor(record))
  .map((record) => ({
    ...record,
    market: marketFor(record),
    email_source: record.emailSource,
    is_indie: record.isIndie,
    source_url: record.sourceUrl,
  }))
  .sort((a, b) => a.market.localeCompare(b.market) || a.name.localeCompare(b.name));

writeFileSync("data/launch-market-shops.csv", toCsv(rows, columns));
console.log(`Wrote ${rows.length} launch-market shops to data/launch-market-shops.csv`);
