#!/usr/bin/env node
// Turn exported feedback into a ranked themes and feature-request report.
//
// Input: one file or a directory of .csv/.json exports. Supported shapes:
//   - a plain array of records
//   - an object with an items/records array
//   - a Reddit listing response ({ data: { children: [...] } })
// CSV columns are matched by common names (text, body, review, comment,
// message, title, rating, date, url, source).
//
//   node scripts/feedback-report.mjs
//   node scripts/feedback-report.mjs --input=data/feedback
//   node scripts/feedback-report.mjs --input=reviews.csv --out=/tmp/report.md
//
// Writes data/feedback-report.md and data/feedback-themes.csv by default.
// The report is generated data: read the quotes and check the themes before
// putting anything on a roadmap.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { parseCsv, writeFileAtomic } from "./lib/directory.mjs";
import {
  mergeFeedbackItems,
  normalizeFeedbackRecord,
  redditListingToFeedback,
  summarizeFeedback,
} from "./lib/feedback.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const inline = args.find((arg) => arg.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  if (index === -1) return null;
  const value = args[index + 1];
  return value && !value.startsWith("--") ? value : true;
};

const input = flag("input") ?? "data/feedback";
const out = flag("out") ?? "data/feedback-report.md";
const csvOut = flag("csv") ?? "data/feedback-themes.csv";
const top = Number(flag("top") ?? 12);
if (input === true || out === true || csvOut === true) {
  console.error("--input, --out and --csv need paths.");
  process.exit(1);
}
if (!Number.isFinite(top) || top < 1) {
  console.error("--top must be a positive number.");
  process.exit(1);
}
if (!existsSync(input)) {
  console.error(
    `No feedback at ${input}.\n\n` +
      "Export reviews or survey replies to CSV/JSON, or collect public posts with:\n" +
      "  node scripts/feedback-reddit.mjs --subreddits=books,booksuggestions\n\n" +
      "Then run this command again.",
  );
  process.exit(1);
}

function filesIn(path) {
  if (statSync(path).isDirectory()) {
    return readdirSync(path)
      .filter((name) => /\.(csv|json)$/i.test(name))
      .sort()
      .map((name) => join(path, name));
  }
  return [path];
}

function itemsFromJson(parsed, sourceName) {
  if (Array.isArray(parsed)) return parsed.map((row) => normalizeFeedbackRecord(row, { source: sourceName }));
  if (parsed?.data?.children) {
    return redditListingToFeedback(parsed, { subreddit: sourceName });
  }
  const rows = parsed?.items ?? parsed?.records ?? parsed?.data ?? parsed?.reviews ?? null;
  if (Array.isArray(rows)) return rows.map((row) => normalizeFeedbackRecord(row, { source: sourceName }));
  return [];
}

const lists = [];
const inputs = [];
for (const path of filesIn(input)) {
  const name = basename(path, extname(path));
  const text = readFileSync(path, "utf8");
  let items = [];
  try {
    if (extname(path).toLowerCase() === ".csv") {
      items = parseCsv(text)
        .map((row) => normalizeFeedbackRecord(row, { source: name }))
        .filter(Boolean);
    } else {
      items = itemsFromJson(JSON.parse(text), name).filter(Boolean);
    }
  } catch (error) {
    console.error(`Could not read ${path}: ${error.message}`);
    process.exit(1);
  }
  if (items.length) {
    lists.push(items);
    inputs.push({ path, count: items.length });
  }
}

const merged = mergeFeedbackItems(lists);
if (!merged.length) {
  console.error(
    `Found no usable feedback in ${input}. Each row needs at least 8 characters of text ` +
      "in a text, body, review, comment or message field.",
  );
  process.exit(1);
}
const summary = summarizeFeedback(merged);
const now = new Date().toISOString();
const number = (value) => Number(value || 0).toLocaleString("en-US");
const signed = (value) => (value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}`);

const report = [
  "# Feedback report",
  "",
  `Generated ${now} from ${inputs.length} file${inputs.length === 1 ? "" : "s"} (${number(summary.total)} items).`,
  "",
  "**Read the quotes before acting.** This is a lexicon and theme count, not a survey. A theme with",
  "many mentions can still be one loud thread; a feature request repeated twice can be the most",
  "important thing a bookseller tells you. Use it to decide what to read, not what to build.",
  "",
  "## Overall",
  "",
  `- Items: **${number(summary.total)}**`,
  `- Positive / neutral / negative: ${number(summary.positive)} / ${number(summary.neutral)} / ${number(summary.negative)}`,
  `- Average sentiment: ${signed(summary.averageScore)} (range -1 to +1)`,
  summary.ratings.count
    ? `- Ratings: ${number(summary.ratings.count)} · average ${summary.ratings.average.toFixed(2)} / 5 (${Object.entries(summary.ratings.distribution).map(([stars, count]) => `${stars}★ ${count}`).join(", ")})`
    : "- Ratings: none in this batch",
  "",
  "## Themes",
  "",
  "Theme mentions are counted once per item. Negative mentions are items whose overall sentiment",
  "is negative, not a claim that the theme itself is negative.",
  "",
  "| Theme | Mentions | Share | Avg sentiment | Negative | Feature requests |",
  "| --- | ---: | ---: | ---: | ---: | ---: |",
  ...summary.themes.slice(0, top).map(
    (theme) =>
      `| ${theme.label} | ${theme.count} | ${theme.share}% | ${signed(theme.averageScore)} | ${theme.negative} | ${theme.requests} |`,
  ),
  "",
  "## Feature requests",
  "",
  "Extracted from phrases such as \"I wish\", \"would be great if\", \"please add\" and \"is there a",
  "way\". The original sentence is kept so it can be checked.",
  "",
  ...(summary.requests.length
    ? [
        "| # | Request | Mentions | Themes | Avg sentiment |",
        "| ---: | --- | ---: | --- | ---: |",
        ...summary.requests.slice(0, top).map(
          (request, index) =>
            `| ${index + 1} | ${request.request.replace(/\|/g, "\\|")} | ${request.count} | ${request.themes.join(", ") || "—"} | ${signed(request.averageScore)} |`,
        ),
      ]
    : ["No explicit feature requests were found. Ask directly: \"What would make this useful?\""]),
  "",
  "## Sources",
  "",
  "| Source | Items | Avg sentiment | Negative share |",
  "| --- | ---: | ---: | ---: |",
  ...summary.sources.map(
    (source) =>
      `| ${source.source} | ${source.count} | ${signed(source.averageScore)} | ${source.negativeShare}% |`,
  ),
  "",
  "## Trend by month",
  "",
  ...(summary.byMonth.length
    ? [
        "| Month | Items | Avg sentiment |",
        "| --- | ---: | ---: |",
        ...summary.byMonth.map(
          (month) => `| ${month.month} | ${month.count} | ${signed(month.averageScore)} |`,
        ),
      ]
    : ["No dated items in this batch."]),
  "",
  "## What people said",
  "",
  ...summary.themes.slice(0, 6).flatMap((theme) => [
    `### ${theme.label} (${theme.count})`,
    "",
    ...(theme.examples.negative.length
      ? theme.examples.negative.map(
          (example) =>
            `- ${example.text}${example.url ? ` — [source](${example.url})` : ""}${example.source ? ` (${example.source})` : ""}`,
        )
      : ["- No negative examples."]),
    ...(theme.examples.positive.length
      ? theme.examples.positive.map((example) => `- Positive: ${example.text}`)
      : []),
    "",
  ]),
  "## Suggested next bets",
  "",
  "Ranked by explicit requests, then by how many negative items mention the theme. Verify each one",
  "against the quotes and the product strategy before committing.",
  "",
  ...[...summary.themes]
    .sort((a, b) => b.requests - a.requests || b.negative - a.negative || b.count - a.count)
    .slice(0, 5)
    .map(
      (theme, index) =>
        `${index + 1}. **${theme.label}** — ${theme.requests} request${theme.requests === 1 ? "" : "s"}, ${theme.negative} negative item${theme.negative === 1 ? "" : "s"}, ${theme.count} mention${theme.count === 1 ? "" : "s"}.`,
    ),
  "",
  "## Limitations",
  "",
  "- The lexicon does not understand sarcasm, context or code-switching; treat sentiment as a",
  "  sort order, not a measurement.",
  "- Reddit, App Store and survey respondents are self-selected. Counts are not market shares.",
  "- Themes overlap: one item can mention search, hours and events.",
  "- This report contains quotes from public posts or customer feedback. Keep it out of public",
  "  builds, and follow the source platform's attribution and privacy rules when sharing.",
  "",
];
writeFileAtomic(out, `${report.join("\n")}\n`);

const themeColumns = [
  ["id", "theme"],
  ["label", "label"],
  ["count", "mentions"],
  ["share", "share_pct"],
  ["averageScore", "average_sentiment"],
  ["negative", "negative_items"],
  ["requests", "feature_requests"],
].map(([key, label]) => ({ key, label }));
writeFileAtomic(csvOut, `${[
  themeColumns.map((column) => column.label).join(","),
  ...summary.themes.map((theme) =>
    themeColumns.map((column) => `"${String(theme[column.key] ?? "").replace(/"/g, '""')}"`).join(","),
  ),
].join("\n")}\n`);

console.log(
  `Feedback: ${summary.total} items | ${summary.positive} positive, ${summary.neutral} neutral, ${summary.negative} negative | avg ${signed(summary.averageScore)}`,
);
console.log(`Top themes: ${summary.themes.slice(0, 5).map((theme) => `${theme.label} (${theme.count})`).join(", ")}`);
if (summary.requests.length) {
  console.log(`Top requests: ${summary.requests.slice(0, 3).map((request) => `${request.request} (${request.count})`).join(" | ")}`);
}
console.log(`Wrote ${out} and ${csvOut}`);
