#!/usr/bin/env node
// Harvest every `shop=books` mapped in the United States from OpenStreetMap.
//
// By default one US-wide query writes data/osm-us/US-ALL.json. `--states` instead
// queries each state area into US-XX.json, which assigns the state authoritatively
// but takes far longer. Both modes resume from what is already on disk. Overpass is
// a shared, volunteer-funded service: this script sends one request at a time,
// waits between requests, and backs off when the API is busy.
//
// Data © OpenStreetMap contributors, ODbL 1.0.
//
//   node scripts/fetch-bookstores.mjs                 # one US-wide query
//   node scripts/fetch-bookstores.mjs --states        # per-state harvest
//   node scripts/fetch-bookstores.mjs --force         # refetch everything
//   node scripts/fetch-bookstores.mjs --states --only=NY,CA
//   node scripts/fetch-bookstores.mjs --delay=2500    # slower

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { STATES } from "./lib/directory.mjs";

const OUT_DIR = "data/osm-us";
const UA =
  "bookloop/0.3 (independent bookstore directory; +https://github.com/purvab12/bookstore-finder)";
const ENDPOINTS = [
  process.env.OVERPASS_URL,
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
].filter(Boolean);

const args = process.argv.slice(2);
// Accept both --name=value and --name value; a bare flag returns true so the
// caller can reject it instead of silently falling back to a full harvest.
const flag = (name) => {
  const inline = args.find((arg) => arg.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  if (index === -1) return null;
  const value = args[index + 1];
  return value && !value.startsWith("--") ? value : true;
};
const has = (name) => args.includes(`--${name}`);
const FORCE = has("force");
const rawDelay = flag("delay");
if (rawDelay === true) {
  console.error("--delay needs a number of milliseconds, at least 1000.");
  process.exit(1);
}
const delayValue = Number(rawDelay ?? 1500);
if (!Number.isFinite(delayValue) || delayValue < 1000) {
  console.error("--delay must be a number of milliseconds, at least 1000.");
  process.exit(1);
}
const DELAY = delayValue;
const rawOnly = flag("only");
if (rawOnly === true) {
  console.error("--only needs a comma-separated list of state codes, for example --only=NY,CA.");
  process.exit(1);
}
const ONLY = rawOnly
  ? new Set(rawOnly.split(",").map((code) => code.trim().toUpperCase()))
  : null;
if (ONLY) {
  const known = new Set(STATES.map((state) => state.code));
  const unknown = [...ONLY].filter((code) => !known.has(code));
  if (unknown.length) {
    console.error(`Unknown state or territory code: ${unknown.join(", ")}`);
    process.exit(1);
  }
}
// Default is one US-wide query: a single request returns every shop and is far
// more likely to get through than 52 queued state queries. `--states` fetches
// state-by-state, which assigns the state authoritatively but is slow.
const PER_STATE = has("states") || Boolean(ONLY);

function queryFor(code) {
  return `[out:json][timeout:180];area["ISO3166-2"="US-${code}"]->.a;nwr["shop"="books"](area.a);out center tags;`;
}

// Accept both the raw Overpass payload (osm3s) and the wrapped files this script
// writes (state + osmTimestamp), so a cached US-ALL.json is recognised on rerun.
function isValid(payload) {
  return Boolean(payload) && Array.isArray(payload.elements) && (payload.state || payload.osm3s);
}

async function request(query, endpoint) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
      "user-agent": UA,
    },
    body: new URLSearchParams({ data: query }),
    // Above the query's 240 s timeout, so Overpass is not still working on a
    // request the client has already abandoned and retried.
    signal: AbortSignal.timeout(260_000),
  });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} from ${endpoint}: ${text.slice(0, 120)}`);
    error.status = response.status;
    throw error;
  }
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`non-JSON response from ${endpoint}: ${text.slice(0, 120)}`);
  }
  if (!isValid(payload)) throw new Error(`unexpected payload from ${endpoint}`);
  return { payload, endpoint };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function queryState(code) {
  const query = queryFor(code);
  let lastError = null;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const endpoint = ENDPOINTS[(attempt - 1) % ENDPOINTS.length];
    try {
      const { payload, endpoint: used } = await request(query, endpoint);
      return { payload, endpoint: used, query };
    } catch (error) {
      lastError = error;
      const wait = [5, 20, 60][Math.min(attempt - 1, 2)];
      console.warn(`  attempt ${attempt} failed (${error.message.slice(0, 80)}); waiting ${wait}s`);
      await sleep(wait * 1000);
    }
  }
  throw lastError;
}

function existing(path) {
  if (!existsSync(path)) return null;
  try {
    const payload = JSON.parse(readFileSync(path, "utf8"));
    return isValid(payload) && Array.isArray(payload.elements) ? payload : null;
  } catch {
    return null;
  }
}

async function fetchUnitedStates() {
  const path = `${OUT_DIR}/US-ALL.json`;
  const cached = FORCE ? null : existing(path);
  if (cached) {
    console.log(`US cache: ${cached.elements.length} shops (${path})`);
    return cached;
  }
  const query = `[out:json][timeout:240];area["ISO3166-1"="US"]->.a;nwr["shop"="books"](area.a);out center tags;`;
  let lastError = null;
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const endpoint = ENDPOINTS[(attempt - 1) % ENDPOINTS.length];
    try {
      const { payload, endpoint: used } = await request(query, endpoint);
      const record = {
        state: "US",
        name: "United States",
        fetchedAt: new Date().toISOString(),
        endpoint: used,
        query,
        osmTimestamp: payload.osm3s?.timestamp_osm_base || null,
        elements: payload.elements,
      };
      writeFileSync(path, `${JSON.stringify(record)}\n`);
      console.log(`US: ${payload.elements.length} shops via ${used}`);
      return record;
    } catch (error) {
      lastError = error;
      const wait = [5, 15, 30, 45, 60][Math.min(attempt - 1, 4)];
      console.warn(`  attempt ${attempt} failed (${error.message.slice(0, 80)}); waiting ${wait}s`);
      await sleep(wait * 1000);
    }
  }
  throw lastError;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  if (!PER_STATE) {
    await fetchUnitedStates();
    return;
  }

  const states = STATES.filter((state) => !ONLY || ONLY.has(state.code));
  const failures = {};
  let fetched = 0;
  let skipped = 0;
  let totalElements = 0;
  const started = Date.now();

  for (const [index, state] of states.entries()) {
    const path = `${OUT_DIR}/US-${state.code}.json`;
    const cached = FORCE ? null : existing(path);
    if (cached) {
      skipped += 1;
      totalElements += cached.elements.length;
      console.log(`[${index + 1}/${states.length}] ${state.code} cached (${cached.elements.length})`);
      continue;
    }

    process.stdout.write(`[${index + 1}/${states.length}] ${state.code} ${state.name} ... `);
    const startedAt = Date.now();
    try {
      const { payload, endpoint, query } = await queryState(state.code);
      const record = {
        state: state.code,
        name: state.name,
        fetchedAt: new Date().toISOString(),
        endpoint,
        query,
        osmTimestamp: payload.osm3s?.timestamp_osm_base || null,
        elements: payload.elements,
      };
      writeFileSync(path, `${JSON.stringify(record)}\n`);
      fetched += 1;
      totalElements += payload.elements.length;
      console.log(`${payload.elements.length} shops (${((Date.now() - startedAt) / 1000).toFixed(1)}s)`);
    } catch (error) {
      failures[state.code] = error.message;
      console.log(`FAILED: ${error.message.slice(0, 100)}`);
    }
    if (index < states.length - 1) await sleep(DELAY + Math.floor(Math.random() * 500));
  }

  writeFileSync(`${OUT_DIR}/failures.json`, `${JSON.stringify(failures, null, 2)}\n`);
  const minutes = ((Date.now() - started) / 60000).toFixed(1);
  console.log(
    `\nDone in ${minutes} min: ${fetched} fetched, ${skipped} cached, ${totalElements} shops, ${Object.keys(failures).length} states failed`,
  );
  if (Object.keys(failures).length) {
    console.log(`Re-run the same command to retry only the missing states.`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exit(1);
});
