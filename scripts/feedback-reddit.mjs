#!/usr/bin/env node
// Collect public Reddit posts about bookstores through the official Reddit API.
//
// This is not a scraper. It uses a registered Reddit "script" app and the
// client-credentials OAuth flow, one request at a time, and stores only the
// post title, body, permalink and public metadata. Create the app at
// https://www.reddit.com/prefs/apps (type: script), then set:
//
//   REDDIT_CLIENT_ID=...
//   REDDIT_CLIENT_SECRET=...
//   REDDIT_USER_AGENT=bookloop/0.4 by u/<your-account>
//
//   node scripts/feedback-reddit.mjs --dry-run
//   node scripts/feedback-reddit.mjs --subreddits=books,booksuggestions
//   node scripts/feedback-reddit.mjs --queries="indie bookstore,bookstore near me"
//
// Output: data/feedback/reddit-YYYY-MM-DD.json, readable by
// scripts/feedback-report.mjs. Respect each subreddit's rules: reading public
// posts is not permission to post, and quoted material needs attribution.

import { mkdirSync } from "node:fs";
import { writeFileAtomic } from "./lib/directory.mjs";
import { mergeFeedbackItems, redditListingToFeedback, redditSearchUrl } from "./lib/feedback.mjs";

const OUT_DIR = "data/feedback";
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

const subreddits = String(flag("subreddits") ?? "books,booksuggestions")
  .split(",")
  .map((value) => value.trim().replace(/^r\//i, ""))
  .filter(Boolean);
const queries = String(flag("queries") ?? "indie bookstore,local bookstore,bookstore near me")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const limit = Number(flag("limit") ?? 100);
const time = String(flag("time") ?? "year");
const sort = String(flag("sort") ?? "relevance");
if (!subreddits.length || !queries.length) {
  console.error("Give at least one subreddit and one query.");
  process.exit(1);
}
if (!Number.isFinite(limit) || limit < 1) {
  console.error("--limit must be a positive number.");
  process.exit(1);
}

const clientId = process.env.REDDIT_CLIENT_ID;
const clientSecret = process.env.REDDIT_CLIENT_SECRET;
const userAgent = process.env.REDDIT_USER_AGENT || "bookloop/0.4 (bookstore directory research)";
const dryRun = has("dry-run");

if (dryRun) {
  for (const subreddit of subreddits) {
    for (const query of queries) {
      console.log(redditSearchUrl({ subreddit, query, limit, time, sort }));
    }
  }
  console.log(`\nDry run: ${subreddits.length * queries.length} requests. Nothing fetched or written.`);
  process.exit(0);
}

if (!clientId || !clientSecret) {
  console.error(
    "Reddit needs an OAuth app.\n" +
      "1. Create a script app at https://www.reddit.com/prefs/apps\n" +
      "2. Set REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET and REDDIT_USER_AGENT in your environment\n" +
      "3. Re-run this command, or use --dry-run to see the request URLs first.\n" +
      "Do not commit those values. Do not use an account you do not control.",
  );
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function token() {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: {
      authorization: `Basic ${basic}`,
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": userAgent,
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) {
    throw new Error(
      `Reddit token request failed (HTTP ${response.status}). Check the app type and credentials.`,
    );
  }
  return payload.access_token;
}

async function search(accessToken, subreddit, query) {
  const url = redditSearchUrl({ subreddit, query, limit, time, sort });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${accessToken}`, "user-agent": userAgent },
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 429 && attempt === 1) {
      console.warn("  rate limited; waiting 10s");
      await sleep(10_000);
      continue;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status} for r/${subreddit} "${query}"`);
    return response.json();
  }
  return null;
}

async function main() {
  const accessToken = await token();
  const lists = [];
  let requests = 0;
  for (const subreddit of subreddits) {
    for (const query of queries) {
      requests += 1;
      process.stdout.write(`[${requests}/${subreddits.length * queries.length}] r/${subreddit} "${query}" ... `);
      try {
        const payload = await search(accessToken, subreddit, query);
        const items = payload ? redditListingToFeedback(payload, { subreddit, query }) : [];
        lists.push(items);
        console.log(`${items.length} posts`);
      } catch (error) {
        console.log(`failed: ${error.message}`);
      }
      // Reddit's OAuth limit is 100 queries per minute; one request per 1.5s is
      // well inside it and leaves room for the token refresh.
      await sleep(1500);
    }
  }
  const merged = mergeFeedbackItems(lists);
  if (!merged.length) {
    console.error("No posts collected. Nothing written.");
    process.exit(1);
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const out = `${OUT_DIR}/reddit-${date}.json`;
  writeFileAtomic(
    out,
    `${JSON.stringify(
      {
        source: "reddit",
        fetchedAt: new Date().toISOString(),
        subreddits,
        queries,
        time,
        sort,
        items: merged,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`\nWrote ${merged.length} posts to ${out}`);
  console.log("Next: node scripts/feedback-report.mjs --input=data/feedback");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
