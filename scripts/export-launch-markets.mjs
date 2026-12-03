#!/usr/bin/env node
// Export a reviewable slice for the three data-backed launch markets.
// The full directory stays gitignored; this small CSV is the fixture a
// reviewer can inspect without rerunning the Overture harvest.

import { readFileSync, writeFileSync } from "node:fs";
import { toCsv } from "./lib/directory.mjs";

const CITIES = new Map([
  ["Seattle, WA", "Seattle"],
  ["New York, NY", "New York City"],
  ["Brooklyn, NY", "New York City"],
  ["Bronx, NY", "New York City"],
  ["Queens, NY", "New York City"],
  ["Staten Island, NY", "New York City"],
  ["Chicago, IL", "Chicago"],
]);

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
  .filter((record) => CITIES.has(`${record.city}, ${record.state}`))
  .map((record) => ({
    ...record,
    market: CITIES.get(`${record.city}, ${record.state}`),
    email_source: record.emailSource,
    is_indie: record.isIndie,
    source_url: record.sourceUrl,
  }))
  .sort((a, b) => a.market.localeCompare(b.market) || a.name.localeCompare(b.name));

writeFileSync("data/launch-market-shops.csv", toCsv(rows, columns));
console.log(`Wrote ${rows.length} launch-market shops to data/launch-market-shops.csv`);
