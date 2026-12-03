#!/usr/bin/env node
// Enrich the national directory from each bookshop's own website.
//
// Only public business contact pages are read, robots.txt is honoured, requests
// are rate limited, and body size is capped. This is the stage that produces the
// email list for partnership outreach; OSM itself carries an email for only a
// small share of shops.
//
//   node scripts/enrich-contacts.mjs --limit=50
//   node scripts/enrich-contacts.mjs --state=NY --limit=100
//   node scripts/enrich-contacts.mjs --force          # redo every shop, including checked ones
//   node scripts/enrich-contacts.mjs --retry-errors   # retry only transient error:* results
//
// Writes data/us-bookstores.json, .csv and data/us-bookstores-outreach.csv.

import { existsSync, readFileSync } from "node:fs";
import {
  EXPORTED_FIELDS,
  extractEmails,
  extractSocials,
  findContactLinks,
  findContactLinksInSitemap,
  isTransientError,
  pickBestEmail,
  robotsAllows,
  toCsv,
  writeFileAtomic,
} from "./lib/directory.mjs";

const JSON_PATH = "data/us-bookstores.json";
const CSV_PATH = "data/us-bookstores.csv";
const OUTREACH_PATH = "data/us-bookstores-outreach.csv";
const UA =
  "bookloop/0.3 (independent bookstore directory; +https://github.com/purvab12/bookstore-finder)";
const MAX_BYTES = 600_000;

const args = process.argv.slice(2);
// Accept both --name=value and --name value; a bare flag returns true so the
// caller can reject it instead of silently ignoring it.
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
const LIMIT = rawLimit ? Number(rawLimit) : 0;
if (rawLimit && (!Number.isFinite(LIMIT) || LIMIT < 1)) {
  console.error("--limit must be a positive number of shops.");
  process.exit(1);
}
const rawState = flag("state");
if (rawState === true) {
  console.error("--state needs a two-letter code, for example --state=NY.");
  process.exit(1);
}
const STATE = rawState?.toUpperCase();
const FORCE = has("force");
const DEEP = has("deep");
const RETRY_ERRORS = has("retry-errors");
const SAVE_ONLY = has("save-only");
const numeric = (name, fallback, min, max) => {
  const raw = flag(name);
  if (raw === true) {
    console.error(`--${name} needs a number of at least ${min}.`);
    process.exit(1);
  }
  const value = Number(raw ?? fallback);
  if (!Number.isFinite(value) || value < min) {
    console.error(`--${name} must be a number of at least ${min}.`);
    process.exit(1);
  }
  return Math.min(max, value);
};
const DELAY = numeric("delay", 900, 250, 60_000);
const CONCURRENCY = numeric("concurrency", 4, 1, 8);
const MAX_PAGES = numeric("pages", 3, 1, 4);
// Deep mode adds a sitemap and a few conventional paths, but not an open crawl.
const DEEP_PAGE_LIMIT = MAX_PAGES + 5;
const CONTACT_PATHS = [
  "/contact",
  "/contact-us",
  "/about",
  "/about-us",
  "/pages/contact",
  "/pages/contact-us",
  "/info",
  "/visit",
];
const PERMANENT_FAILURE = /^(robots|bad-website|no-website|error:HTTP (401|403|404|410|451|456))/;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const robotsCache = new Map();
const hostNextSlot = new Map();
const hostDelays = new Map();
const hostQueues = new Map();

// One request at a time per host, so two workers cannot race past the delay.
function withHostLock(host, task) {
  const previous = hostQueues.get(host) || Promise.resolve();
  const next = previous.then(task, task);
  hostQueues.set(host, next.catch(() => {}));
  return next;
}

async function waitForHost(host, extraDelay = 0) {
  const now = Date.now();
  const next = hostNextSlot.get(host) || 0;
  if (next > now) await sleep(next - now);
  const crawlDelay = (hostDelays.get(host) || 0) * 1000;
  hostNextSlot.set(host, Date.now() + Math.max(DELAY, crawlDelay) + extraDelay);
}

// Read at most MAX_BYTES off the wire. `response.text()` would buffer the whole
// body first, so the documented cap has to be enforced on the stream.
async function readCapped(response, { allowXml = false } = {}) {
  const type = response.headers.get("content-type") || "";
  const html = /text\/html|application\/xhtml/i.test(type);
  if (!html && !(allowXml && /xml/i.test(type))) {
    throw new Error(`not html (${type.slice(0, 40)})`);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      const remaining = MAX_BYTES - size;
      if (value.byteLength >= remaining) {
        chunks.push(value.subarray(0, remaining));
        size = MAX_BYTES;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

// Follow redirects by hand so robots.txt is checked for every origin we touch,
// not only the one named in the directory. Apex -> www is the common case.
async function fetchText(url, attempt = 1, options = {}) {
  let current = url;
  for (let hop = 0; hop < 5; hop += 1) {
    const rules = await allowed(current);
    if (!rules.allowed) throw new Error("robots.txt disallows this page");
    await waitForHost(new URL(current).hostname);
    const host = new URL(current).hostname;
    const response = await withHostLock(host, async () => {
      await waitForHost(host);
      return fetch(current, {
        redirect: "manual",
        headers: {
          "user-agent": UA,
          accept: "text/html,application/xhtml+xml",
          "accept-language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(12_000),
      });
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error(`HTTP ${response.status} without a Location header`);
      await response.body?.cancel();
      current = new URL(location, current).toString();
      continue;
    }
    if ((response.status === 429 || response.status === 503) && attempt < 3) {
      const retryAfter = Number(response.headers.get("retry-after")) || attempt * 3;
      await response.body?.cancel();
      await sleep(Math.min(retryAfter, 30) * 1000);
      return fetchText(url, attempt + 1, options);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status}`);
    }
    return { text: await readCapped(response, options), url: current };
  }
  throw new Error("too many redirects");
}

async function readIfAllowed(url, options = {}) {
  const rules = await allowed(url);
  if (!rules.allowed) return null;
  try {
    return await fetchText(url, 1, options);
  } catch {
    return null;
  }
}

async function robotsFor(origin) {
  if (robotsCache.has(origin)) return robotsCache.get(origin);
  let text = "";
  try {
    const host = new URL(origin).hostname;
    const response = await withHostLock(host, async () => {
      await waitForHost(host);
      return fetch(`${origin}/robots.txt`, {
        headers: { "user-agent": UA },
        signal: AbortSignal.timeout(8000),
      });
    });
    if (response.ok) text = (await response.text()).slice(0, 100_000);
  } catch {
    // No robots.txt (or unreachable): crawling the public site is allowed.
  }
  const { crawlDelay } = robotsAllows(text, "/", UA);
  if (crawlDelay) hostDelays.set(new URL(origin).hostname, crawlDelay);
      const entry = { text, crawlDelay };
  robotsCache.set(origin, entry);
  return entry;
}

async function allowed(url) {
  const parsed = new URL(url);
  const { text } = await robotsFor(parsed.origin);
  const result = robotsAllows(text, `${parsed.pathname}${parsed.search}`, UA);
  return result;
}

async function enrichOne(record) {
  const result = { ...record };
  if (!record.website) {
    result.enrichmentStatus = "no-website";
    return result;
  }
  if (record.email && !FORCE) {
    result.enrichmentStatus = "already-had-email";
    return result;
  }

  let base;
  try {
    base = new URL(record.website);
  } catch {
    // A malformed URL will not improve on retry; record the outcome so the
    // crawl can finish instead of re-targeting it on every run.
    result.enrichmentStatus = "bad-website";
    result.enrichedAt = new Date().toISOString();
    return result;
  }

  const emails = [];
  const instagram = new Set();
  const facebook = new Set();
  const pages = [];
  try {
    const rootRules = await allowed(base.toString());
    if (!rootRules.allowed) {
      // robots.txt is a permanent answer for this crawl; only --force retries it.
      result.enrichmentStatus = "robots";
      result.enrichedAt = new Date().toISOString();
      return result;
    }

    // Resolve contact links against the page we actually landed on: an apex ->
    // www redirect otherwise makes every same-site link look cross-host.
    const home = await fetchText(base.toString());
    pages.push(home.url);
    emails.push(...extractEmails(home.text));
    const socials = extractSocials(home.text);
    socials.instagram.forEach((url) => instagram.add(url));
    socials.facebook.forEach((url) => facebook.add(url));

    for (const link of findContactLinks(home.text, home.url, { limit: MAX_PAGES - 1 })) {
      const rules = await allowed(link);
      if (!rules.allowed) continue;
      const page = await fetchText(link);
      pages.push(page.url);
      emails.push(...extractEmails(page.text));
      const socialsInner = extractSocials(page.text);
      socialsInner.instagram.forEach((url) => instagram.add(url));
      socialsInner.facebook.forEach((url) => facebook.add(url));
    }

    if (DEEP && !pickBestEmail([...new Set(emails)], new URL(home.url).hostname)) {
      // A shop may hide its contact page in a sitemap, or simply not link it.
      const candidates = [];
      const sitemap = await readIfAllowed(new URL("/sitemap.xml", home.url).toString(), {
        allowXml: true,
      });
      if (sitemap) {
        candidates.push(
          ...findContactLinksInSitemap(sitemap.text, sitemap.url, { limit: 2 }),
        );
      }
      if (!candidates.length) {
        for (const path of CONTACT_PATHS) {
          candidates.push(new URL(path, home.url).toString());
        }
      }
      for (const link of candidates) {
        if (pages.length >= DEEP_PAGE_LIMIT) break;
        if (pages.includes(link)) continue;
        const page = await readIfAllowed(link);
        if (!page) continue;
        pages.push(page.url);
        emails.push(...extractEmails(page.text));
        const extraSocials = extractSocials(page.text);
        extraSocials.instagram.forEach((url) => instagram.add(url));
        extraSocials.facebook.forEach((url) => facebook.add(url));
        if (pickBestEmail([...new Set(emails)], new URL(home.url).hostname)) break;
      }
    }

    const best = pickBestEmail([...new Set(emails)], new URL(home.url).hostname);
    if (best) {
      result.email = best;
      result.emailSource = pages.length > 1 ? "contact-page" : "homepage";
      result.enrichmentStatus = "email-found";
    } else {
      result.enrichmentStatus = "no-email";
    }
    if (instagram.size) result.instagram = [...instagram][0];
    if (facebook.size) result.facebook = [...facebook][0];
    result.contactPage = pages[1] || null;
    result.enrichedAt = new Date().toISOString();
    return result;
  } catch (error) {
    result.enrichmentStatus = `error:${String(error.message).slice(0, 40)}`;
    result.enrichedAt = new Date().toISOString();
    return result;
  }
}

const CSV_COLUMNS = EXPORTED_FIELDS.map(({ key, column }) => ({ key, label: column }));

const OUTREACH_COLUMNS = [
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

function save(records) {
  writeFileAtomic(JSON_PATH, `${JSON.stringify(records, null, 2)}\n`);
  writeFileAtomic(CSV_PATH, toCsv(records, CSV_COLUMNS));
  const outreach = records
    .filter((record) => record.email && record.isIndie === 1)
    .sort(
      (a, b) =>
        String(a.state || "").localeCompare(String(b.state || "")) ||
        String(a.city || "").localeCompare(String(b.city || "")) ||
        a.name.localeCompare(b.name),
    );
  writeFileAtomic(OUTREACH_PATH, toCsv(outreach, OUTREACH_COLUMNS));
  return outreach.length;
}

async function main() {
  if (!existsSync(JSON_PATH)) {
    throw new Error(`Missing ${JSON_PATH}. Run: node scripts/build-directory.mjs`);
  }
  const all = JSON.parse(readFileSync(JSON_PATH, "utf8"));
  if (SAVE_ONLY) {
    // Rebuild the outreach CSV from the current directory without crawling.
    const count = save(all);
    console.log(`Wrote ${JSON_PATH}, ${CSV_PATH}, ${OUTREACH_PATH} (${count} outreach rows)`);
    return;
  }
  let targets = all.filter((record) => record.website);
  if (STATE) targets = targets.filter((record) => record.state === STATE);
  // Resume: skip shops already checked in an earlier pass, not just those that
  // produced an email, so an interrupted crawl does not re-fetch the failures.
  // --retry-errors re-opens only the transient error:* results; robots and bad URLs
  // stay checked unless --force is used.
  if (DEEP) {
    // Look again at every shop that still has no email, even one checked
    // before: the extractor now knows about sitemaps and obfuscated addresses.
    targets = targets.filter(
      (record) =>
        !record.email && !PERMANENT_FAILURE.test(record.enrichmentStatus || ""),
    );
  } else if (!FORCE) {
    targets = targets.filter(
      (record) =>
        (!record.email && !record.enrichedAt) ||
        (RETRY_ERRORS && isTransientError(record.enrichmentStatus || "")),
    );
  }
  if (LIMIT) targets = targets.slice(0, LIMIT);

  console.log(
    `Enriching ${targets.length} shops (concurrency ${CONCURRENCY}, ${DELAY}ms between requests per host)${DEEP ? " in deep mode (sitemaps and conventional contact paths)" : ""}`,
  );

  const byId = new Map(all.map((record) => [record.id, record]));
  let done = 0;
  let emails = 0;
  let socials = 0;
  let skipped = 0;
  const statuses = {};

  const queue = [...targets];
  async function worker() {
    while (queue.length) {
      const record = queue.shift();
      const enriched = await enrichOne(record);
      byId.set(record.id, enriched);
      done += 1;
      const status = enriched.enrichmentStatus || "unknown";
      statuses[status] = (statuses[status] || 0) + 1;
      if (status === "email-found") emails += 1;
      if (enriched.instagram || enriched.facebook) socials += 1;
      if (status === "robots" || status.startsWith("no-website") || status === "bad-website") skipped += 1;
      if (done % 10 === 0 || done === targets.length) {
        const snapshot = [...byId.values()];
        const outreachCount = save(snapshot);
        console.log(
          `  ${done}/${targets.length} | emails ${emails} | socials ${socials} | skipped ${skipped} | outreach rows ${outreachCount}`,
        );
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const final = [...byId.values()];
  const outreachCount = save(final);
  console.log(`\nDone: ${done} checked, ${emails} new emails, ${socials} with socials`);
  console.log(`Statuses: ${JSON.stringify(statuses)}`);
  console.log(`Wrote ${JSON_PATH}, ${CSV_PATH}, ${OUTREACH_PATH} (${outreachCount} outreach rows)`);
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exit(1);
});
