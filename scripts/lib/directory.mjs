// Shared helpers for the national bookstore directory pipeline.
// No dependencies: the fetch/build/enrich scripts and the tests all import this.

import { createHash } from "node:crypto";
import { renameSync, unlinkSync, writeFileSync } from "node:fs";

export const STATES = [
  { code: "AL", name: "Alabama" },
  { code: "AK", name: "Alaska" },
  { code: "AZ", name: "Arizona" },
  { code: "AR", name: "Arkansas" },
  { code: "CA", name: "California" },
  { code: "CO", name: "Colorado" },
  { code: "CT", name: "Connecticut" },
  { code: "DE", name: "Delaware" },
  { code: "DC", name: "District of Columbia" },
  { code: "FL", name: "Florida" },
  { code: "GA", name: "Georgia" },
  { code: "HI", name: "Hawaii" },
  { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" },
  { code: "IN", name: "Indiana" },
  { code: "IA", name: "Iowa" },
  { code: "KS", name: "Kansas" },
  { code: "KY", name: "Kentucky" },
  { code: "LA", name: "Louisiana" },
  { code: "ME", name: "Maine" },
  { code: "MD", name: "Maryland" },
  { code: "MA", name: "Massachusetts" },
  { code: "MI", name: "Michigan" },
  { code: "MN", name: "Minnesota" },
  { code: "MS", name: "Mississippi" },
  { code: "MO", name: "Missouri" },
  { code: "MT", name: "Montana" },
  { code: "NE", name: "Nebraska" },
  { code: "NV", name: "Nevada" },
  { code: "NH", name: "New Hampshire" },
  { code: "NJ", name: "New Jersey" },
  { code: "NM", name: "New Mexico" },
  { code: "NY", name: "New York" },
  { code: "NC", name: "North Carolina" },
  { code: "ND", name: "North Dakota" },
  { code: "OH", name: "Ohio" },
  { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" },
  { code: "PA", name: "Pennsylvania" },
  { code: "PR", name: "Puerto Rico" },
  { code: "RI", name: "Rhode Island" },
  { code: "SC", name: "South Carolina" },
  { code: "SD", name: "South Dakota" },
  { code: "TN", name: "Tennessee" },
  { code: "TX", name: "Texas" },
  { code: "UT", name: "Utah" },
  { code: "VT", name: "Vermont" },
  { code: "VA", name: "Virginia" },
  { code: "WA", name: "Washington" },
  { code: "WV", name: "West Virginia" },
  { code: "WI", name: "Wisconsin" },
  { code: "WY", name: "Wyoming" },
  // Territories are part of the US bookstore market and have ISO 3166-2 areas.
  { code: "AS", name: "American Samoa" },
  { code: "GU", name: "Guam" },
  { code: "MP", name: "Northern Mariana Islands" },
  { code: "VI", name: "U.S. Virgin Islands" },
];

export const STATE_CODES = new Set(STATES.map((state) => state.code));

const STATE_BY_NAME = new Map(STATES.map((state) => [state.name.toLowerCase(), state.code]));
// Common postal abbreviations that show up in address tags.
const STATE_ALIASES = new Map([
  ["calif", "CA"],
  ["colo", "CO"],
  ["conn", "CT"],
  ["del", "DE"],
  ["fla", "FL"],
  ["ga", "GA"],
  ["ill", "IL"],
  ["ind", "IN"],
  ["kan", "KS"],
  ["ky", "KY"],
  ["la", "LA"],
  ["md", "MD"],
  ["mass", "MA"],
  ["mich", "MI"],
  ["minn", "MN"],
  ["miss", "MS"],
  ["mo", "MO"],
  ["mont", "MT"],
  ["neb", "NE"],
  ["nev", "NV"],
  ["okla", "OK"],
  ["ore", "OR"],
  ["penn", "PA"],
  ["tenn", "TN"],
  ["tex", "TX"],
  ["vt", "VT"],
  ["va", "VA"],
  ["wash", "WA"],
  ["wva", "WV"],
  ["wis", "WI"],
  ["wyo", "WY"],
  ["washington dc", "DC"],
  ["washington d.c", "DC"],
  ["d.c", "DC"],
  ["us virgin islands", "VI"],
  ["virgin islands", "VI"],
  ["marianas", "MP"],
]);

/** Turn "California", "calif." or "CA" into "CA". Returns null when unknown. */
export function normalizeState(value) {
  if (!value) return null;
  const cleaned = String(value)
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase();
  if (STATE_CODES.has(upper)) return upper;
  const lower = cleaned.toLowerCase();
  return STATE_BY_NAME.get(lower) || STATE_ALIASES.get(lower) || null;
}

/** Add https:// when a website tag omits the scheme; reject non-http(s). */
export function normalizeUrl(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  // Reject non-web schemes (mailto:, tel:, javascript:) instead of prefixing them.
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme && !["http", "https"].includes(scheme)) return null;
  const withScheme = scheme ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (!url.hostname.includes(".")) return null;
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

/**
 * Normalise one Overture Maps Places record into the directory shape. The
 * harvester writes a compact record; source, release and licences travel
 * alongside it so a rebuild can be audited.
 */
export function normalizeOvertureRecord(raw, fallbackState = null, release = null) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim();
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (!raw.id) return null;
  // Overture's bookstore category also carries calendar shops, book fairs,
  // adult stores and lodging; those are not the shops this directory lists.
  if (
    /(adult books?|adult bookstore|guest house|calendar club|go! (games|calendars)|scholastic book fair|christian science reading room|adventist book center|book fair)/i.test(
      name,
    ) ||
    /^(bookstore|book store|books|book shop|bookshop)$/i.test(name)
  ) {
    return null;
  }
  const status = String(raw.operatingStatus || "").toLowerCase();
  if (status === "closed" || status === "permanently_closed") return null;

  const websites = Array.isArray(raw.websites) ? raw.websites : [];
  let website = null;
  for (const candidate of websites) {
    const normalized = normalizeUrl(candidate);
    if (normalized) {
      website = normalized;
      break;
    }
  }
  const phones = Array.isArray(raw.phones) ? raw.phones : [];
  const phone = phones.map((value) => String(value || "").trim()).find(Boolean) || null;
  const emails = Array.isArray(raw.emails) ? raw.emails : [];
  const email =
    emails
      .map((value) => String(value || "").trim().toLowerCase())
      .find((value) => isUsableEmail(value)) || null;
  const socials = Array.isArray(raw.socials) ? raw.socials : [];
  const instagram =
    socials
      .map((value) => String(value || "").trim())
      .find((value) => /^https?:\/\/(?:www\.)?instagram\.com\//i.test(value)) || null;
  const facebook =
    socials
      .map((value) => String(value || "").trim())
      .find((value) => /^https?:\/\/(?:www\.|m\.)?facebook\.com\//i.test(value)) || null;

  // Overture uses ISO 3166-2 (`US-NY`); normalizeState expects `NY`.
  const rawState = String(raw.state || raw.region || fallbackState || "").replace(/^US-/i, "");
  const state = normalizeState(rawState) || normalizeState(fallbackState) || null;
  const brand = raw.brand ? String(raw.brand).trim() : null;
  const chain = isChain({ brand }, name, website);

  return {
    id: `overture-${raw.id}`,
    osmType: null,
    osmId: null,
    name,
    street: raw.street || null,
    unit: null,
    city: raw.city || null,
    state,
    postcode: raw.postcode || null,
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    website,
    phone,
    email,
    instagram,
    facebook,
    openingHours: null,
    description: null,
    brand,
    isIndie: chain ? 0 : 1,
    source: "overture",
    // Overture has no per-place public page; the GERS id is the stable record.
    sourceUrl: "https://explore.overturemaps.org/",
    // The release date is not a shop check; leave the freshness field empty
    // for dataset-only rows instead of implying a visit.
    checkedAt: null,
    emailSource: email ? "overture" : null,
  };
}

/** Split OSM address tags into the pieces the directory stores. */
export function parseAddress(tags = {}) {
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ").trim();
  const city =
    tags["addr:city"] || tags["addr:town"] || tags["addr:village"] || tags["addr:place"] || null;
  return {
    street: street || null,
    unit: tags["addr:unit"] || tags["addr:suite"] || null,
    city: city ? String(city).trim() : null,
    state: normalizeState(tags["addr:state"]),
    postcode: tags["addr:postcode"] ? String(tags["addr:postcode"]).trim() : null,
  };
}

export const CHAINS = [
  "barnes & noble",
  "barnes and noble",
  "b. dalton",
  "books-a-million",
  "books a million",
  "booksa-million",
  "half price books",
  "hudson booksellers",
  "hudson news",
  "waldenbooks",
  "borders",
  "crown books",
  "kinokuniya",
  "bookoff",
  "book-off",
  "follett",
  "nebraska bookstores",
  "bncollege",
  "ecampus",
  "textbook",
  "campus bookstore",
  "campus store",
  "college bookstore",
  "college store",
  "university bookstore",
  "university store",
  "friends of the library",
  "goodwill",
  "salvation army",
  "thriftbooks",
  "amazon books",
  "waterstones",
  "whsmith",
  "indigo",
  "chapters",
  "dymocks",
  "books inc.",
  // Chains and franchises that Overture's bookstore category carries.
  "calendar club",
  "go! games",
  "go! calendars",
  "scholastic book fair",
  "newbury comics",
  "mardel",
  "deseret book",
  "seagull book",
  "book warehouse",
  "christian science reading room",
  "adventist book center",
  "lifeway",
  "2nd & charles",
  "2nd and charles",
  "hastings",
  "copperfield's books",
  "copperfields books",
  "tattered cover",
  "walls of books",
  "coliseum of comics",
  "vintage stock",
  "comics-n-stuff",
  "graham crackers comics",
  "new england comics",
];

// Domains that are chains even when the name does not carry the brand.
const CHAIN_DOMAINS = [
  "bkstr.com",
  "bncollege.com",
  "follett.com",
  "barnesandnoble.com",
  "booksamillion.com",
  "neebo.com",
];

function chainHost(website) {
  try {
    return new URL(String(website)).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

/** Chains carry brand tags, a known chain domain or a known name. */
export function isChain(tags = {}, name = "", website = null) {
  if (tags.brand || tags["brand:wikidata"]) return true;
  const host = chainHost(website);
  if (CHAIN_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))) return true;
  const haystack = `${name} ${tags.brand || ""}`.toLowerCase();
  return CHAINS.some((chain) => haystack.includes(chain));
}

/** Key used to group likely duplicates: case, punctuation and a leading "the" removed. */
export function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\bthe\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function haversineMeters(a, b) {
  if (![a?.lat, a?.lon, b?.lat, b?.lon].every(Number.isFinite)) return Infinity;
  const toRad = (value) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function filledFields(record) {
  const fields = [
    "website",
    "phone",
    "email",
    "instagram",
    "facebook",
    "openingHours",
    "street",
    "city",
    "postcode",
  ];
  return fields.reduce((count, field) => count + (record[field] ? 1 : 0), 0);
}

function mergeRecords(cluster) {
  const primary = [...cluster].sort((a, b) => filledFields(b) - filledFields(a) || String(a.id).localeCompare(String(b.id)))[0];
  const merged = { ...primary };
  for (const record of cluster) {
    if (record === primary) continue;
    for (const field of Object.keys(primary)) {
      if (field === "emailSource") continue;
      if (merged[field] === null || merged[field] === undefined || merged[field] === "") {
        if (record[field] !== null && record[field] !== undefined && record[field] !== "") {
          merged[field] = record[field];
          // The address and its provenance must travel together; a generic
          // field copy would leave an Overture email with no source.
          if (field === "email") merged.emailSource = record.emailSource || null;
        }
      }
    }
  }
  merged.mergedIds = cluster
    .filter((record) => record.id !== primary.id)
    .map((record) => record.id)
    .sort();
  merged.mergedCount = cluster.length;
  // Keep every source a merged listing came from instead of crediting only the
  // primary, which would hide the Overture copy behind the OSM one (or back).
  const sources = [...new Set(cluster.map((record) => record.source).filter(Boolean))].sort();
  if (sources.length) merged.source = sources.join("+");
  const osm = cluster.find((record) => record.source === "osm" && record.sourceUrl);
  if (osm) merged.sourceUrl = osm.sourceUrl;
  // A website or brand copied from a secondary source can change the chain
  // answer. Reclassify on the merged record, not just on a brand change;
  // otherwise a chain domain from the losing record stays "independent".
  if (isChain({ brand: merged.brand }, merged.name, merged.website)) {
    merged.isIndie = 0;
  } else if (merged.brand && merged.brand !== primary.brand) {
    merged.isIndie = 1;
  }
  return merged;
}

/**
 * Collapse records that share a normalised name and sit within `meters` of each
 * other. Different branches of one shop share a name but are far apart, so they
 * stay separate.
 */
export function mergeDuplicates(records, { meters = 150 } = {}) {
  const groups = new Map();
  for (const record of records) {
    const key = normalizeName(record.name);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }

  const output = [];
  let mergedCount = 0;
  for (const group of groups.values()) {
    const clusters = [];
    for (const record of group) {
      const cluster = clusters.find((members) =>
        members.some((member) => haversineMeters(member, record) <= meters),
      );
      if (cluster) cluster.push(record);
      else clusters.push([record]);
    }
    for (const cluster of clusters) {
      if (cluster.length === 1) output.push(cluster[0]);
      else {
        mergedCount += cluster.length - 1;
        output.push(mergeRecords(cluster));
      }
    }
  }
  return { records: output, mergedCount };
}

const EMAIL_RE = /[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/gi;
const BAD_TLDS =
  /\.(png|jpe?g|gif|svg|webp|avif|css|js|json|xml|woff2?|ttf|eot|ico|mp4|webm|pdf)$/i;
const BAD_DOMAINS = [
  "example.com",
  "example.org",
  "domain.com",
  "yourdomain.com",
  "email.com",
  // Template and font-vendor addresses that leak into generated sites.
  "mystore.com",
  "latofonts.com",
  "sentry.io",
  "sentry-next.wixpress.com",
  "wixpress.com",
  "w3.org",
  "schema.org",
  "squarespace.com",
  "godaddy.com",
  "cloudflare.com",
];
const PREFERRED_PREFIXES = [
  "info",
  "hello",
  "hi",
  "contact",
  "events",
  "orders",
  "shop",
  "books",
  "bookstore",
  "manager",
  "owner",
  "team",
  "mail",
  "general",
];

/** Reject template, vendor and asset addresses that are not a shop's inbox. */
export function isUsableEmail(value) {
  if (!value) return false;
  const email = String(value).trim().toLowerCase();
  if (email.length > 96) return false;
  if (!/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i.test(email)) return false;
  if (BAD_TLDS.test(email)) return false;
  const [local, domain] = email.split("@");
  if (!local || !domain || local.length > 64) return false;
  if (BAD_DOMAINS.some((bad) => domain === bad || domain.endsWith(`.${bad}`))) return false;
  if (/^(u003e|u003c|2x|3x|1x)$/.test(local)) return false;
  return true;
}

const CLOUDFLARE_EMAIL_RE = /(?:data-cfemail=["']|email-protection#)([0-9a-f]{6,})/gi;

/** Decode Cloudflare's email obfuscation: XOR every byte with the first byte. */
export function decodeCfEmail(encoded) {
  const hex = String(encoded || "")
    .trim()
    .replace(/^#/, "");
  if (hex.length < 4 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const key = Number.parseInt(hex.slice(0, 2), 16);
  let email = "";
  for (let index = 2; index < hex.length; index += 2) {
    email += String.fromCharCode(Number.parseInt(hex.slice(index, index + 2), 16) ^ key);
  }
  return isUsableEmail(email) ? email.toLowerCase() : null;
}

/** Turn `info [at] shop [dot] example` into a normal address before matching. */
function deobfuscateEmailText(text) {
  return String(text)
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, "@")
    .replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, ".");
}

/** Pull plausible business emails out of HTML, mailto: links included. */
export function extractEmails(html, { limit = 20 } = {}) {
  if (!html) return [];
  const found = new Set();
  const add = (value) => {
    const email = String(value || "")
      .replace(/^mailto:/i, "")
      .replace(/^['"]|['"]$/g, "")
      .trim()
      .toLowerCase();
    if (!isUsableEmail(email) || found.has(email)) return;
    found.add(email);
  };

  const text = String(html)
    .replace(/\\u0040/g, "@")
    .replace(/&#64;/gi, "@")
    .replace(/&#x40;/gi, "@");

  // Cloudflare replaces the address with hex; decode it before matching.
  for (const match of text.matchAll(CLOUDFLARE_EMAIL_RE)) {
    if (found.size >= limit) break;
    add(decodeCfEmail(match[1]));
  }
  for (const candidate of [text, deobfuscateEmailText(text)]) {
    for (const match of candidate.matchAll(EMAIL_RE)) {
      if (found.size >= limit) break;
      add(match[0]);
    }
  }
  return [...found].slice(0, limit);
}

// Every column the directory exports to CSV, SQLite and D1, in display order.
// This one list drives the CSV header, the verification query, the row mapper
// and the digest, so a new field cannot reach one artefact and miss another.
export const EXPORTED_FIELDS = [
  { key: "id", column: "id" },
  { key: "osmType", column: "osm_type" },
  { key: "osmId", column: "osm_id" },
  { key: "name", column: "name" },
  { key: "city", column: "city" },
  { key: "state", column: "state" },
  { key: "postcode", column: "postcode" },
  { key: "street", column: "street" },
  { key: "unit", column: "unit" },
  { key: "lat", column: "lat" },
  { key: "lon", column: "lon" },
  { key: "website", column: "website" },
  { key: "phone", column: "phone" },
  { key: "email", column: "email" },
  { key: "instagram", column: "instagram" },
  { key: "facebook", column: "facebook" },
  { key: "openingHours", column: "opening_hours" },
  { key: "isIndie", column: "is_indie" },
  { key: "brand", column: "brand" },
  { key: "description", column: "description" },
  { key: "source", column: "source" },
  { key: "sourceUrl", column: "source_url" },
  { key: "checkedAt", column: "checked_at" },
  { key: "enrichedAt", column: "enriched_at" },
  { key: "emailSource", column: "email_source" },
];

const DIGEST_FIELDS = EXPORTED_FIELDS.map((field) => field.key);

/** Content hash over every exported column; row order does not matter. */
export function directoryDigest(records) {
  const lines = records
    .map((record) => {
      const values = DIGEST_FIELDS.map((field) => {
        const raw = record[field];
        if (raw === null || raw === undefined || raw === "") return "";
        if (field === "lat" || field === "lon") {
          const value = Number(raw);
          return Number.isFinite(value) ? value : "";
        }
        if (field === "isIndie") return Number(raw) ? 1 : 0;
        return String(raw);
      });
      return JSON.stringify(values);
    })
    .sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

/** Same-domain business addresses first, then the usual inbox prefixes. */
export function pickBestEmail(emails, siteHost = "") {
  const host = String(siteHost).toLowerCase().replace(/^www\./, "");
  const score = (email) => {
    const [local, domain] = email.split("@");
    const bare = String(domain).replace(/^www\./, "");
    let value = 0;
    if (host && (bare === host || bare.endsWith(`.${host}`))) value += 100;
    if (PREFERRED_PREFIXES.includes(local)) value += 50 - PREFERRED_PREFIXES.indexOf(local);
    if (/noreply|no-reply|donotreply|privacy|abuse|postmaster|webmaster/.test(local)) value -= 40;
    return value;
  };
  return [...emails].sort((a, b) => score(b) - score(a) || a.localeCompare(b))[0] || null;
}

// Path segments that identify content, not a shop profile.
const SOCIAL_CONTENT_SEGMENTS = {
  "instagram.com": new Set([
    "accounts",
    "p",
    "reel",
    "reels",
    "stories",
    "tv",
    "explore",
    "sharer",
    "share",
    "dialog",
    "login",
  ]),
  "facebook.com": new Set([
    "sharer",
    "share",
    "dialog",
    "login",
    "photo",
    "photos",
    "watch",
    "permalink.php",
    "story.php",
    "story",
    "stories",
    "reel",
    "reels",
    "video",
    "videos",
    "video.php",
    "posts",
    "groups",
    "events",
  ]),
};

/**
 * Canonicalise an Instagram/Facebook profile URL or bare @handle. Return null
 * for another host, a share/login page, a post/reel/story/video, or a URL with
 * no profile path. Kept in one place so the importer and the HTML extractor do
 * not drift.
 */
export function canonicalSocialUrl(value, host) {
  const text = String(value ?? "").trim().slice(0, 200);
  if (!text) return null;
  const expected = String(host || "")
    .replace(/^www\./i, "")
    .toLowerCase();
  if (expected !== "instagram.com" && expected !== "facebook.com") return null;

  const normalized = normalizeUrl(text);
  if (!normalized) {
    if (/\s/.test(text) || text.includes(".")) return null;
    const handle = text.replace(/^@+/, "").replace(/[^A-Za-z0-9_.]/g, "");
    if (handle.length < 2) return null;
    return `https://www.${expected}/${handle}`;
  }

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }
  const actual = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  if (actual !== expected && !actual.endsWith(`.${expected}`)) return null;
  const pathname = parsed.pathname.replace(/\/+$/, "");
  const segments = pathname.split("/").filter(Boolean);
  const blocked = segments.some((segment) =>
    SOCIAL_CONTENT_SEGMENTS[expected].has(segment.toLowerCase()),
  );
  if (blocked) return null;

  if (expected === "facebook.com") {
    if (segments.length === 1 && segments[0].toLowerCase() === "profile.php") {
      const id = parsed.searchParams.get("id");
      return id ? `https://www.facebook.com/profile.php?id=${encodeURIComponent(id)}` : null;
    }
    if (!segments.length) return null;
    if (segments[0].toLowerCase() === "pages" && segments.length < 2) return null;
    return `https://www.facebook.com${pathname}`;
  }

  // Instagram profile URLs have exactly one path segment; nested paths are
  // posts, reels, stories or other content and were rejected above.
  return segments.length === 1 ? `https://www.instagram.com/${segments[0]}` : null;
}

/** Instagram/Facebook profile links, cleaned of share and tracking URLs. */
export function extractSocials(html, { limit = 10 } = {}) {
  if (!html) return { instagram: [], facebook: [] };
  const links = new Set();
  for (const match of String(html).matchAll(/href\s*=\s*["']([^"']+)["']/gi)) links.add(match[1]);
  for (const match of String(html).matchAll(/https?:\/\/(?:www\.)?(?:instagram|facebook)\.com\/[A-Za-z0-9_.\-\/?=&%#]+/gi)) {
    links.add(match[0]);
  }
  const instagram = [];
  const facebook = [];
  for (const href of links) {
    let url;
    try {
      url = new URL(href, "https://example.invalid");
    } catch {
      continue;
    }
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    let normalized = null;
    if (host === "instagram.com" || host.endsWith(".instagram.com")) {
      normalized = canonicalSocialUrl(url.href, "instagram.com");
      if (normalized) instagram.push(normalized);
    } else if (host === "facebook.com" || host.endsWith(".facebook.com")) {
      normalized = canonicalSocialUrl(url.href, "facebook.com");
      if (normalized) facebook.push(normalized);
    }
    if (instagram.length + facebook.length >= limit * 2) break;
  }
  return {
    instagram: [...new Set(instagram)].slice(0, limit),
    facebook: [...new Set(facebook)].slice(0, limit),
  };
}

/** Links on the same host that look like contact/about pages. */
export function findContactLinks(html, baseUrl, { limit = 3 } = {}) {
  if (!html) return [];
  const base = new URL(baseUrl);
  // Treat www and the apex as one site; either can be the canonical host.
  const bareHost = (hostname) => String(hostname).replace(/^www\./i, "").toLowerCase();
  const scored = new Map();
  for (const match of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
    const href = match[1];
    const label = match[2].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    let url;
    try {
      url = new URL(href, base);
    } catch {
      continue;
    }
    if (bareHost(url.hostname) !== bareHost(base.hostname)) continue;
    if (!/^https?:$/.test(url.protocol)) continue;
    const path = url.pathname.toLowerCase();
    if (/\.(pdf|jpe?g|png|gif|zip|mp4|ics|xml|rss|json|csv)$/i.test(path)) continue;
    const haystack = `${path} ${label.toLowerCase()}`;
    let score = 0;
    if (/contact|reach|email|get in touch/.test(haystack)) score += 5;
    if (/about|visit|store info|hours|location/.test(haystack)) score += 3;
    if (/staff|team|press|events/.test(haystack)) score += 1;
    if (score === 0) continue;
    url.hash = "";
    const key = url.toString();
    if (!scored.has(key) || scored.get(key) < score) scored.set(key, score);
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([url]) => url);
}

/** Contact-ish same-host URLs from a sitemap, for shops whose homepage hides them. */
export function findContactLinksInSitemap(xml, baseUrl, { limit = 2 } = {}) {
  if (!xml) return [];
  const base = new URL(baseUrl);
  const bareHost = (hostname) => String(hostname).replace(/^www\./i, "").toLowerCase();
  const links = new Set();
  for (const match of String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    let url;
    try {
      url = new URL(match[1].replace(/&amp;/g, "&"), base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    if (bareHost(url.hostname) !== bareHost(base.hostname)) continue;
    if (!/contact|about|visit|info/i.test(url.pathname)) continue;
    if (/\.(pdf|jpe?g|png|gif|zip|mp4|ics)$/i.test(url.pathname)) continue;
    url.hash = "";
    links.add(url.toString());
    if (links.size >= limit) break;
  }
  return [...links];
}

/** Minimal robots.txt parser: user-agent groups, allow/disallow prefixes, crawl delay. */
export function parseRobots(text = "") {
  const groups = [];
  let current = null;
  let expectingAgent = false;
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) {
      current = null;
      expectingAgent = false;
      continue;
    }
    const index = line.indexOf(":");
    if (index === -1) continue;
    const key = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();
    if (key === "user-agent") {
      if (!current || !expectingAgent) {
        current = { agents: [], allow: [], disallow: [], crawlDelay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      expectingAgent = true;
      continue;
    }
    expectingAgent = false;
    if (!current) continue;
    if (key === "disallow" && value) current.disallow.push(value);
    else if (key === "allow" && value) current.allow.push(value);
    else if (key === "crawl-delay") {
      const delay = Number(value);
      if (Number.isFinite(delay) && delay >= 0) current.crawlDelay = delay;
    }
  }
  return groups;
}

function ruleMatches(rule, path) {
  const escaped = rule
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\\\$$/, "$");
  return new RegExp(`^${escaped}`).test(path);
}

/** Does robots.txt allow `path` for our agent? Longest matching rule wins, Allow on ties. */
export function robotsAllows(text, path = "/", userAgent = "bookloop") {
  const groups = parseRobots(text);
  if (!groups.length) return { allowed: true, crawlDelay: null };
  const token = String(userAgent).toLowerCase().split(/[ /]/)[0];
  let selected = groups.filter((group) =>
    group.agents.some((agent) => agent !== "*" && agent.length > 1 && token.includes(agent)),
  );
  if (!selected.length) selected = groups.filter((group) => group.agents.includes("*"));
  if (!selected.length) return { allowed: true, crawlDelay: null };

  let best = { length: -1, allow: true };
  let crawlDelay = null;
  for (const group of selected) {
    for (const rule of group.disallow) {
      if (ruleMatches(rule, path) && rule.length > best.length) best = { length: rule.length, allow: false };
    }
    for (const rule of group.allow) {
      if (ruleMatches(rule, path) && rule.length >= best.length) best = { length: rule.length, allow: true };
    }
    if (group.crawlDelay !== null) crawlDelay = Math.max(crawlDelay ?? 0, group.crawlDelay);
  }
  return { allowed: best.length === -1 ? true : best.allow, crawlDelay };
}

// Territory names vary between sources, so map the Census variants when a shape
// file includes them.
const TERRITORY_CODES = new Map([
  ["guam", "GU"],
  ["american samoa", "AS"],
  ["virgin islands", "VI"],
  ["united states virgin islands", "VI"],
  ["northern mariana islands", "MP"],
  ["commonwealth of the northern mariana islands", "MP"],
]);

/** Build a compact point-in-polygon index from a US states GeoJSON file. */
export function loadStateShapes(geojson) {
  const shapes = [];
  for (const feature of geojson?.features || []) {
    const properties = feature?.properties || {};
    // Natural Earth uses lowercase `name`; the Census TIGERweb uses `NAME`.
    const label = properties.name || properties.NAME || properties.BASENAME || "";
    const name = String(label).toLowerCase();
    const state = normalizeState(label) || TERRITORY_CODES.get(name);
    if (!state || !feature?.geometry) continue;
    const polygons =
      feature.geometry.type === "Polygon"
        ? [feature.geometry.coordinates]
        : feature.geometry.type === "MultiPolygon"
          ? feature.geometry.coordinates
          : [];
    for (const polygon of polygons) {
      const ring = polygon?.[0];
      if (!Array.isArray(ring) || ring.length < 3) continue;
      let minLon = 180;
      let minLat = 90;
      let maxLon = -180;
      let maxLat = -90;
      for (const point of ring) {
        const [lon, lat] = point;
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
      shapes.push({
        state,
        ring,
        bbox: [minLon, minLat, maxLon, maxLat],
        area: (maxLon - minLon) * (maxLat - minLat),
      });
    }
  }
  return shapes;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** State code for a coordinate, using the smallest containing polygon. */
export function stateForPoint(lat, lon, shapes) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !shapes?.length) return null;
  let best = null;
  for (const shape of shapes) {
    const [minLon, minLat, maxLon, maxLat] = shape.bbox;
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue;
    if (!pointInRing(lon, lat, shape.ring)) continue;
    if (!best || shape.area < best.area) best = shape;
  }
  return best?.state || null;
}

export function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(records, columns) {
  const header = columns.map((column) => csvEscape(column.label)).join(",");
  const lines = records.map((record) =>
    columns.map((column) => csvEscape(typeof column.value === "function" ? column.value(record) : record[column.key])).join(","),
  );
  // LF keeps generated files clean in git; CSV readers and Excel accept it.
  return `${[header, ...lines].join("\n")}\n`;
}

/** Write beside the target and rename, so a crash never leaves a half file. */
export function writeFileAtomic(path, content) {
  const temp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(temp, content);
    renameSync(temp, path);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      // The temp file may never have been created; nothing to clean up.
    }
    throw error;
  }
}

/**
 * Read the outreach log's suppression sets. A shop is suppressed while it has a
 * row whose status is not `released`; marking a discarded batch `released` frees
 * those shops again, as the data README promises.
 */
export function parseOutreachLog(text = "") {
  const ids = new Set();
  const emails = new Set();
  const lines = String(text).split(/\r?\n/).filter(Boolean);
  if (!lines.length) return { ids, emails };
  const start = /^id,/i.test(lines[0]) ? 1 : 0;
  for (const line of lines.slice(start)) {
    const fields = line.split(",");
    const id = (fields[0] || "").replace(/^"|"$/g, "");
    const status = (fields[1] || "").replace(/^"|"$/g, "").trim().toLowerCase();
    if (status === "released") continue;
    const email = (fields[3] || "").replace(/^"|"$/g, "").toLowerCase();
    if (id) ids.add(id);
    if (email) emails.add(email);
  }
  return { ids, emails };
}

/** Retry only failures that a later attempt can fix (network, timeout, 429, 5xx). */
export function isTransientError(status = "") {
  return /^error:(fetch failed|terminated|The operation was aborted|HTTP (408|425|429|5\d\d))/.test(
    String(status),
  );
}

/** SQL literal for D1/SQLite. */
export function sqlValue(value) {
  if (value === null || value === undefined || value === "") return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * Split CSV text into rows of cells. Handles quoted commas, doubled quotes and
 * CRLF; a UTF-8 BOM is ignored. Used by the directory verifier, the permitted
 * source importer and the Census geocoder response parser.
 */
export function parseCsvRows(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let field = "";
  let row = [];
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Parse CSV with a header row into objects, ignoring wholly empty lines. */
export function parseCsv(text) {
  const [header, ...body] = parseCsvRows(text);
  if (!header) return [];
  const columns = header.map((name) => String(name).trim());
  return body
    .filter((cells) => cells.some((cell) => cell !== ""))
    .map((cells) => Object.fromEntries(columns.map((name, index) => [name, cells[index] ?? ""])));
}
