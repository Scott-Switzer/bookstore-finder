#!/usr/bin/env node
// Cache the BLS QCEW benchmark used by the coverage report.
//
// QCEW is public-domain data published by the U.S. Bureau of Labor Statistics.
// The series is private book retailers and news dealers (NAICS 2022 459210):
// employer establishments, not a census of every bookshop. It excludes
// non-employers and public/university stores, and it includes news dealers.
// Use it to sanity-check the directory, never as a target to hit.
//
//   node scripts/fetch-qcew-benchmark.mjs
//   node scripts/fetch-qcew-benchmark.mjs --period=2025/2
//   node scripts/fetch-qcew-benchmark.mjs --period=2024/a --force
//
// The result is small and committed, so coverage-gaps works offline.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { writeFileAtomic } from "./lib/directory.mjs";
import {
  QCEW_LABEL,
  QCEW_SOURCE,
  parseQcewStateCsv,
  qcewUrl,
} from "./lib/sources.mjs";

const OUT = "data/benchmarks/qcew-book-retailers.json";
const UA = "bookloop/0.4 (bookstore directory coverage benchmark)";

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

const period = flag("period") ?? "2025/2";
if (period === true || !/^\d{4}\/(a|[1-4])$/.test(String(period))) {
  console.error("--period must look like 2025/2 or 2024/a.");
  process.exit(1);
}
if (!has("force") && existsSync(OUT)) {
  console.log(`${OUT} already exists. Pass --force to refresh it.`);
  process.exit(0);
}

async function main() {
  const url = qcewUrl(period);
  const response = await fetch(url, {
    headers: { "user-agent": UA, accept: "text/csv" },
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new Error(`BLS QCEW returned HTTP ${response.status} for ${url}.`);
  const parsed = parseQcewStateCsv(await response.text(), { period });
  if (parsed.states.length < 50) {
    throw new Error(
      `Only ${parsed.states.length} state rows parsed; the QCEW file shape changed or the period is incomplete.`,
    );
  }
  const payload = {
    ...parsed,
    label: QCEW_LABEL,
    source: QCEW_SOURCE,
    url,
    fetchedAt: new Date().toISOString(),
    caveats: [
      "Private employer establishments only; non-employers and public/university stores are excluded.",
      "NAICS 459210 also includes news dealers, so the count is an upper bound for bookshops.",
      "QCEW is a benchmark, not a list of stores and not a coverage target.",
    ],
    byState: Object.fromEntries(
      parsed.states.map((row) => [row.state, { establishments: row.establishments }]),
    ),
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileAtomic(OUT, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(
    `Wrote ${OUT}: ${payload.states.length} states, ${payload.total.toLocaleString("en-US")} private establishments (${period}).`,
  );
  console.log("Refresh the coverage report with: node scripts/coverage-gaps.mjs");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
