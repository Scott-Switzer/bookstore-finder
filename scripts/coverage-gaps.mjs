#!/usr/bin/env node
// Turn the national directory into an actionable coverage report.
//
// The question this answers is not "how do we get more rows?" — the directory
// already has far more listings than the official count of private book
// retailers. It answers: where is the directory thin, which rows have no way to
// reach the shop, how much of the email data is unverified, and which states or
// cities should a person work on next?
//
//   node scripts/coverage-gaps.mjs
//   node scripts/coverage-gaps.mjs --no-benchmark
//   node scripts/coverage-gaps.mjs --min-city=15 --top=25
//
// Reads data/us-bookstores.json and, when present,
// data/benchmarks/qcew-book-retailers.json.
// Writes data/coverage-gaps.csv, data/coverage-gaps-cities.csv and
// data/coverage-gaps-report.md.

import { existsSync, readFileSync } from "node:fs";
import { toCsv, writeFileAtomic } from "./lib/directory.mjs";
import {
  buildCityCoverage,
  buildStateCoverage,
  buildWorkQueue,
  QCEW_LABEL,
  QCEW_SOURCE,
} from "./lib/sources.mjs";

const JSON_PATH = "data/us-bookstores.json";
const BENCHMARK_PATH = "data/benchmarks/qcew-book-retailers.json";
const OUT_STATE = "data/coverage-gaps.csv";
const OUT_CITY = "data/coverage-gaps-cities.csv";
const OUT_QUEUE = "data/coverage-workqueue.csv";
const OUT_REPORT = "data/coverage-gaps-report.md";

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
const minCity = Number(flag("min-city") ?? 10);
if (!Number.isFinite(minCity) || minCity < 1) {
  console.error("--min-city must be a positive number.");
  process.exit(1);
}
const top = Number(flag("top") ?? 20);
if (!Number.isFinite(top) || top < 1) {
  console.error("--top must be a positive number.");
  process.exit(1);
}

const records = JSON.parse(readFileSync(JSON_PATH, "utf8"));
if (!Array.isArray(records) || !records.length) {
  console.error(`${JSON_PATH} is empty or not an array. Run: node scripts/build-directory.mjs`);
  process.exit(1);
}
const benchmark = !has("no-benchmark") && existsSync(BENCHMARK_PATH)
  ? JSON.parse(readFileSync(BENCHMARK_PATH, "utf8"))
  : null;
if (!benchmark && !has("no-benchmark")) {
  console.warn(
    `No ${BENCHMARK_PATH}; the report will omit the official benchmark. ` +
      "Run: node scripts/fetch-qcew-benchmark.mjs",
  );
}

const states = buildStateCoverage(records, benchmark);
const cities = buildCityCoverage(records, { minListings: minCity, limit: Math.max(top, 40) });
// Build the full set once for counts, then build a separately balanced 500-row queue.
// Slicing the full list would take only the first action bucket.
const fullQueue = buildWorkQueue(records, { limit: records.length });
const queue = buildWorkQueue(records, { limit: 500 });
const queueByReason = fullQueue.reduce((map, row) => {
  map[row.reason] = (map[row.reason] || 0) + 1;
  return map;
}, {});
const totals = records.reduce(
  (sum, record) => {
    sum.listings += 1;
    if (Number(record.isIndie) === 1) sum.indie += 1;
    const reachable = Boolean(
      record.website || record.phone || record.email || record.instagram || record.facebook,
    );
    if (reachable) sum.reachable += 1;
    else sum.unreachable += 1;
    if (!record.city) sum.missingCity += 1;
    if (record.emailSource === "homepage" || record.emailSource === "contact-page") sum.siteFound += 1;
    else if (record.emailSource === "overture") sum.overtureEmails += 1;
    else if (record.emailSource === "osm") sum.osmEmails += 1;
    else if (String(record.emailSource || "").startsWith("source:")) {
      sum.supplementalEmails += 1;
    } else if (record.email) sum.unknownEmails += 1;
    return sum;
  },
  {
    listings: 0,
    indie: 0,
    reachable: 0,
    unreachable: 0,
    missingCity: 0,
    siteFound: 0,
    overtureEmails: 0,
    osmEmails: 0,
    supplementalEmails: 0,
    unknownEmails: 0,
  },
);

const benchmarkTotal = benchmark?.total ?? null;
const listingRatio = benchmarkTotal ? Number((totals.listings / benchmarkTotal).toFixed(2)) : null;
const byState = new Map(states.map((row) => [row.state, row]));
const underCovered = states
  .filter((row) => row.benchmark && row.benchmark >= 50 && row.ratio !== null)
  .sort((a, b) => a.ratio - b.ratio)
  .slice(0, 8);
const overCovered = states
  .filter((row) => row.benchmark && row.benchmark >= 40 && row.ratio !== null)
  .sort((a, b) => b.ratio - a.ratio)
  .slice(0, 8);
const gapRows = [...states].sort((a, b) => b.gapScore - a.gapScore).slice(0, top);

const percent = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(0)}%` : "0%");
const number = (value) => Number(value || 0).toLocaleString("en-US");

const STATE_COLUMNS = [
  ["state", "state"],
  ["listings", "listings"],
  ["indie", "indie"],
  ["chain", "chain"],
  ["benchmark", "bls_qcew_establishments"],
  ["ratio", "listings_vs_qcew"],
  ["withEmail", "with_email"],
  ["siteFoundEmails", "site_found_emails"],
  ["datasetEmails", "dataset_emails"],
  ["osmEmails", "osm_emails"],
  ["unverifiedEmails", "unverified_emails"],
  ["unverifiedEmailShare", "unverified_email_share_pct"],
  ["withWebsite", "with_website"],
  ["reachable", "reachable"],
  ["unreachable", "unreachable"],
  ["indieWithoutContact", "indie_without_contact"],
  ["noWebsiteIndie", "indie_without_website"],
  ["missingCity", "missing_city"],
  ["staleEnriched", "stale_enrichment_365d"],
  ["duplicateReviewGroups", "duplicate_review_groups"],
  ["gapScore", "gap_score"],
].map(([key, label]) => ({ key, label }));

const QUEUE_COLUMNS = [
  ["urgency", "urgency"],
  ["reason", "reason"],
  ["flags", "review_flags"],
  ["name", "name"],
  ["city", "city"],
  ["state", "state"],
  ["website", "website"],
  ["email", "email"],
  ["emailSource", "email_source"],
  ["phone", "phone"],
  ["instagram", "instagram"],
  ["facebook", "facebook"],
  ["source", "source"],
  ["sourceUrl", "source_url"],
  ["checkedAt", "checked_at"],
  ["enrichedAt", "enriched_at"],
  ["id", "id"],
].map(([key, label]) => ({ key, label }));

const CITY_COLUMNS = [
  ["city", "city"],
  ["state", "state"],
  ["listings", "listings"],
  ["indie", "indie"],
  ["withEmail", "with_email"],
  ["siteFoundEmails", "site_found_emails"],
  ["datasetEmails", "dataset_emails"],
  ["osmEmails", "osm_emails"],
  ["unverifiedEmails", "unverified_emails"],
  ["unverifiedEmailShare", "unverified_email_share_pct"],
  ["reachable", "reachable"],
  ["indieWithoutContact", "indie_without_contact"],
  ["noWebsiteIndie", "indie_without_website"],
  ["gapScore", "gap_score"],
].map(([key, label]) => ({ key, label }));

const report = [
  "# Coverage gaps — where to work next",
  "",
  `Generated ${new Date().toISOString()} from \`${JSON_PATH}\` (${number(totals.listings)} rows).`,
  "",
  "This report is deliberately about **verified contactability**, not row count. A directory",
  "that adds more unverified rows makes the outreach queue worse, not better.",
  "",
  "## The headline",
  "",
  `- Listings: **${number(totals.listings)}** (${number(totals.indie)} independent)`,
  benchmarkTotal
    ? `- BLS QCEW benchmark: ${number(benchmarkTotal)} establishments (${QCEW_LABEL})`
    : "- BLS QCEW benchmark: not loaded",
  listingRatio
    ? `- Listings per benchmark establishment: **${listingRatio}×**`
    : "- Listings per benchmark establishment: n/a",
  `- Reachable by any channel: ${number(totals.reachable)} (${percent(totals.reachable, totals.listings)})`,
  `- No email, website, phone or social: ${number(totals.unreachable)}`,
  `- Email found on the shop's own site: ${number(totals.siteFound)}`,
  `- Email supplied by Overture (unverified): ${number(totals.overtureEmails)}`,
  `- Email from OSM tags (unverified): ${number(totals.osmEmails)}`,
  `- Email supplied by a supplemental directory: ${number(totals.supplementalEmails)}`,
  `- Email with no recorded source: ${number(totals.unknownEmails)}`,
  `- Rows with no city: ${number(totals.missingCity)}`,
  "",
  ...(listingRatio && listingRatio > 1.3
    ? [
        "> **Read this first.** The directory holds more listings than the official count of private",
        "> employer book retailers. That does not mean every row is a real, open, independent shop: it",
        "> means the next win is **precision and contactability**, not another bulk harvest. Treat the",
        "> duplicate-review and unverified-email columns as the work queue.",
        "",
      ]
    : []),
  "The benchmark is not a target. QCEW excludes non-employers and public/university stores, and",
  "it includes news dealers, so it is an order-of-magnitude sanity check rather than a census.",
  "",
  "## Priority states by gap score",
  "",
  "Gap score weights indie shops with no contact channel (×4), unverified emails (×0.5),",
  "missing cities (×2), indie shops without a website (×1), stale enrichment (×0.25) and same-name",
  "groups that need a duplicate review (×2). It is a prioritization index, not a quality grade.",
  "",
  "| State | Listings | Indie | No contact | No website | Unverified email | Missing city | Duplicate groups | Gap score |",
  "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ...gapRows.map(
    (row) =>
      `| ${row.state} | ${row.listings} | ${row.indie} | ${row.indieWithoutContact} | ${row.noWebsiteIndie} | ${row.unverifiedEmails} | ${row.missingCity} | ${row.duplicateReviewGroups} | ${row.gapScore} |`,
  ),
  "",
  "## Where the directory is thin against the benchmark",
  "",
  "| State | Listings | QCEW establishments | Listings / QCEW | Indie | Indie without contact |",
  "| --- | ---: | ---: | ---: | ---: | ---: |",
  ...underCovered.map(
    (row) =>
      `| ${row.state} | ${row.listings} | ${row.benchmark} | ${row.ratio}× | ${row.indie} | ${row.indieWithoutContact} |`,
  ),
  "",
  "## Where the directory is over the benchmark (review for false positives)",
  "",
  "| State | Listings | QCEW establishments | Listings / QCEW | Duplicate groups |",
  "| --- | ---: | ---: | ---: | ---: |",
  ...overCovered.map(
    (row) =>
      `| ${row.state} | ${row.listings} | ${row.benchmark} | ${row.ratio}× | ${row.duplicateReviewGroups} |`,
  ),
  "",
  "## City guides: the strongest candidates",
  "",
  `Cities with at least ${minCity} listings, sorted by size. Site-found email is the number a city`,
  "guide can actually use; dataset email still needs verification.",
  "",
  "| City | State | Listings | Indie | Site-found email | Unverified email | Unverified share | Indie without contact |",
  "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  ...cities.slice(0, 30).map(
    (row) =>
      `| ${row.city} | ${row.state} | ${row.listings} | ${row.indie} | ${row.siteFoundEmails} | ${row.unverifiedEmails} | ${row.unverifiedEmailShare ?? "—"}${row.unverifiedEmailShare === null ? "" : "%"} | ${row.indieWithoutContact} |`,
  ),
  "",
  "## Row-level work queue",
  "",
  `There are ${number(fullQueue.length)} independent shops without a site-found email. The full`,
  `queue in \`${OUT_QUEUE}\` is balanced across the cheapest action first: crawlable websites`,
  `(${number(queueByReason["crawl-for-email"] || 0)}), dataset addresses to verify`,
  `(${number(queueByReason["verify-dataset-email"] || 0)}), social/phone only`,
  `(${number(queueByReason["social-or-phone-only"] || 0)}) and no channel at all`,
  `(${number(queueByReason["no-contact-channel"] || 0)}). The urgency score reflects missing`,
  "contact channels and missing city, but the queue is ordered by the action that costs least.",
  "This is a verification list, not a send list.",
  "",
  "Review flags mark rows that may not be independent bookshops (comics, campus stores,",
  "Friends-of-the-Library) or that are missing a city. Flags are hints, not verdicts.",
  "",
  "Five examples per action, so one hard bucket does not fill the table. The CSV is ordered",
  "by the cheapest action first.",
  "",
  "| Urgency | Action | Flags | Shop | City | State | Website | Unverified email |",
  "| ---: | --- | --- | --- | --- | --- | --- | --- |",
  ...["crawl-for-email", "verify-dataset-email", "social-or-phone-only", "no-contact-channel"]
    .flatMap((reason) => queue.filter((row) => row.reason === reason).slice(0, 5))
    .map(
      (row) =>
        `| ${row.urgency} | ${row.reason} | ${(row.flags || "—").replace(/\|/g, "\\|")} | ${row.name.replace(/\|/g, "\\|")} | ${row.city || "—"} | ${row.state || "—"} | ${row.website || "—"} | ${row.email || "—"} |`,
    ),
  "",
  "## The work queue",
  "",
  `1. **Verify before adding.** The ${number(totals.overtureEmails)} Overture emails and`,
  `   ${number(totals.osmEmails)} OSM emails are a queue, not a send list. Run an MX check, then a`,
  "   site check, and record `emailSource` when an address is confirmed.",
  `2. **Fix the unreachable rows first.** The ${number(totals.unreachable)} shops with no website,`,
  "   phone, email or social are either closed, misclassified, or a real gap worth a phone call.",
  "   Review the largest states first.",
  "3. **Duplicate review.** Same-name groups in one city are either real branches or a missed",
  "   merge. Review them before a city guide ships.",
  "4. **Add only permitted sources.** Association member lists, shop submissions and partner",
  "   exports go through `scripts/import-source.mjs`, which records the licence and source URL.",
  "   Do not scrape Google Maps, Yelp, Bookshop.org, Libro.fm or a closed reader network.",
  "5. **Then fill state gaps.** Use the thin-benchmark table to decide which association or city",
  "   to work with next; do not mass-import another national dataset to move a count.",
  "",
  "## Files",
  "",
  `- \`${OUT_STATE}\` — one row per state`,
  `- \`${OUT_CITY}\` — one row per city with at least ${minCity} listings`,
  `- \`${OUT_QUEUE}\` — the first 500 indie shops to verify, with a reason per row`,
  `- \`${BENCHMARK_PATH}\` — cached BLS QCEW benchmark${benchmark ? ` (${benchmark.period}, fetched ${benchmark.fetchedAt?.slice(0, 10)})` : ""}`,
  "",
  benchmark
    ? `Benchmark source: ${QCEW_SOURCE}. QCEW is public-domain U.S. government data.`
    : `Benchmark source: ${QCEW_SOURCE} (run scripts/fetch-qcew-benchmark.mjs).`,
  "",
];

writeFileAtomic(OUT_STATE, toCsv(states, STATE_COLUMNS));
writeFileAtomic(OUT_CITY, toCsv(cities, CITY_COLUMNS));
writeFileAtomic(OUT_QUEUE, toCsv(queue, QUEUE_COLUMNS));
writeFileAtomic(OUT_REPORT, `${report.join("\n")}\n`);

console.log(`Listings: ${number(totals.listings)} | indie ${number(totals.indie)}`);
if (listingRatio) {
  console.log(
    `BLS QCEW benchmark: ${number(benchmarkTotal)} establishments; directory is ${listingRatio}× the benchmark.`,
  );
}
console.log(
  `No contact channel: ${number(totals.unreachable)} | site-found email ${number(totals.siteFound)} | unverified email ${number(totals.overtureEmails + totals.osmEmails + totals.supplementalEmails + totals.unknownEmails)}`,
);
console.log(`Top gap states: ${gapRows.slice(0, 6).map((row) => `${row.state} (${row.gapScore})`).join(", ")}`);
console.log(`Work queue: ${queue.length} indie shops without a site-found email`);
console.log(`Wrote ${OUT_STATE}, ${OUT_CITY}, ${OUT_QUEUE}, ${OUT_REPORT}`);
if (byState.get("??")) console.log(`Warning: ${byState.get("??").listings} rows have no state.`);
