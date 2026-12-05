// Lightweight, dependency-free feedback analysis for Bookloop.
//
// The goal is not to replace a human reading the feedback. It is to turn
// hundreds of exported reviews, replies and forum posts into a ranked list of
// themes and concrete feature requests, with quotes a person can check.
//
// Inputs are things the team is allowed to read: survey responses, support
// mail, exported App Store/Play reviews, and posts fetched through Reddit's
// official API with the app's own credentials.

import { createHash } from "node:crypto";

const POSITIVE = new Map(
  Object.entries({
    love: 1.5,
    loved: 1.5,
    loves: 1.2,
    adore: 1.5,
    awesome: 1.4,
    amazing: 1.4,
    excellent: 1.4,
    fantastic: 1.4,
    wonderful: 1.4,
    perfect: 1.4,
    great: 1.2,
    good: 1,
    nice: 1,
    helpful: 1.2,
    friendly: 1.3,
    welcoming: 1.3,
    cozy: 1.2,
    cosy: 1.2,
    charming: 1.2,
    delightful: 1.3,
    beautiful: 1.2,
    gem: 1.3,
    treasure: 1.2,
    best: 1.3,
    favorite: 1.2,
    favourite: 1.2,
    recommend: 1.2,
    recommended: 1.2,
    knowledgeable: 1.2,
    clean: 1,
    affordable: 1.1,
    cheap: 0.8,
    convenient: 1.1,
    fast: 1,
    easy: 1,
    useful: 1.1,
    obsessed: 1.4,
    enjoy: 1.1,
    enjoyed: 1.1,
    happy: 1.1,
    pleased: 1.1,
    impressive: 1.2,
    solid: 1,
    reliable: 1.1,
    worth: 1.1,
    comfortable: 1,
    organized: 1,
    spacious: 1,
    bright: 0.8,
    calm: 0.9,
    quiet: 0.7,
    selection: 0.6,
    curated: 1,
    lovely: 1.2,
    magical: 1.3,
  }),
);

const NEGATIVE = new Map(
  Object.entries({
    hate: 1.5,
    hated: 1.5,
    terrible: 1.5,
    awful: 1.5,
    horrible: 1.5,
    bad: 1.2,
    poor: 1.1,
    disappointing: 1.3,
    disappointed: 1.3,
    frustrating: 1.3,
    frustratingly: 1.2,
    annoying: 1.1,
    rude: 1.4,
    unfriendly: 1.3,
    dirty: 1.2,
    cramped: 1,
    expensive: 1.1,
    overpriced: 1.3,
    pricey: 1,
    slow: 1.1,
    broken: 1.3,
    buggy: 1.3,
    crash: 1.3,
    crashes: 1.3,
    crashed: 1.3,
    confusing: 1.1,
    hard: 0.8,
    difficult: 1,
    missing: 1,
    wrong: 1.2,
    inaccurate: 1.3,
    outdated: 1.2,
    closed: 1,
    empty: 0.8,
    noisy: 0.9,
    crowded: 0.7,
    limited: 0.8,
    useless: 1.4,
    waste: 1.4,
    unusable: 1.4,
    laggy: 1.3,
    clunky: 1.2,
    ugly: 1.2,
    misleading: 1.3,
    scam: 1.5,
    unavailable: 1.1,
    inaccessible: 1.3,
    spam: 1.3,
    fake: 1.3,
    meh: 0.9,
  }),
);

const NEGATORS = new Set([
  "not",
  "no",
  "never",
  "isnt",
  "isn't",
  "arent",
  "aren't",
  "wasnt",
  "wasn't",
  "werent",
  "weren't",
  "dont",
  "don't",
  "doesnt",
  "doesn't",
  "didnt",
  "didn't",
  "cant",
  "can't",
  "cannot",
  "couldnt",
  "couldn't",
  "wont",
  "won't",
  "wouldnt",
  "wouldn't",
  "hardly",
  "barely",
  "without",
]);

const INTENSIFIERS = new Set([
  "very",
  "really",
  "so",
  "extremely",
  "super",
  "incredibly",
  "absolutely",
  "totally",
  "completely",
]);
const DIMINISHERS = new Set(["slightly", "somewhat", "kinda", "kind", "bit", "little"]);

const NEGATIVE_PHRASES = [
  "out of stock",
  "sold out",
  "no parking",
  "no longer",
  "hard to find",
  "couldn't find",
  "could not find",
  "can't find",
  "cannot find",
  "waste of time",
  "not worth",
  "too expensive",
  "never again",
  "doesn't work",
  "does not work",
  "not working",
  "wrong hours",
];
const POSITIVE_PHRASES = [
  "highly recommend",
  "will be back",
  "can't wait",
  "cannot wait",
  "loved it",
  "staff picks",
  "hidden gem",
  "favorite bookstore",
  "favourite bookstore",
];

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[\u2019\u2018]/g, "'")
    .replace(/[^a-z0-9'\s-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Score one piece of text on -1..1, optionally blended with a 1-5 star rating.
 * Negation and intensifiers are handled with a short window, which is enough
 * for short reviews without pretending to be a trained model.
 */
export function scoreSentiment(text, rating = null) {
  const value = String(text || "").toLowerCase().replace(/[\u2019\u2018]/g, "'");
  const tokens = tokenize(value);
  let positive = 0;
  let negative = 0;

  for (const phrase of POSITIVE_PHRASES) if (value.includes(phrase)) positive += 2;
  for (const phrase of NEGATIVE_PHRASES) if (value.includes(phrase)) negative += 2;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const base = POSITIVE.get(token) ?? (NEGATIVE.has(token) ? -NEGATIVE.get(token) : null);
    if (base === null) continue;
    let weight = base;
    const previous = tokens.slice(Math.max(0, index - 3), index);
    if (previous.some((word) => NEGATORS.has(word))) weight *= -1;
    if (index > 0 && INTENSIFIERS.has(tokens[index - 1])) weight *= 1.5;
    if (index > 0 && DIMINISHERS.has(tokens[index - 1])) weight *= 0.5;
    if (weight >= 0) positive += weight;
    else negative += Math.abs(weight);
  }

  const evidence = positive + negative;
  const textScore = evidence ? (positive - negative) / evidence : 0;
  const parsedRating = Number(rating);
  const hasRating = Number.isFinite(parsedRating) && parsedRating >= 1 && parsedRating <= 5;
  const ratingScore = hasRating ? (parsedRating - 3) / 2 : null;
  const score = !hasRating
    ? textScore
    : evidence
      ? textScore * 0.5 + ratingScore * 0.5
      : ratingScore;
  const rounded = Number(clamp(score, -1, 1).toFixed(3));
  return {
    score: rounded,
    label: rounded >= 0.15 ? "positive" : rounded <= -0.15 ? "negative" : "neutral",
    positive: Number(positive.toFixed(2)),
    negative: Number(negative.toFixed(2)),
  };
}

// Theme rules are intentionally readable: each one is a claim a human can audit.
export const THEMES = [
  {
    id: "discovery",
    label: "Finding a shop nearby",
    patterns: [/\bnear ?me\b/i, /\bmap\b/i, /\bnearby\b/i, /\blocal book ?store/i, /\bwhere (?:can|do) i (?:buy|find)/i, /\bdirectory\b/i, /\blocate\b/i],
  },
  {
    id: "search",
    label: "Search and filters",
    patterns: [/\bsearch\b/i, /\bfilter/i, /\bsort\b/i, /\bcategor/i, /\bgenre\b/i, /\badvanced search\b/i],
  },
  {
    id: "hours",
    label: "Hours and open now",
    patterns: [/\bhours?\b/i, /\bopen now\b/i, /\bclosed\b/i, /\bopening time\b/i, /\bwhat time\b/i, /\bsunday\b/i, /\bopen late\b/i],
  },
  {
    id: "events",
    label: "Events and author visits",
    patterns: [/\bevents?\b/i, /\bauthor (?:talk|signing|visit)/i, /\bsigning\b/i, /\breadings?\b/i, /\bbook club\b/i, /\bstory ?time\b/i, /\blaunch party\b/i],
  },
  {
    id: "staff-picks",
    label: "Staff picks and recommendations",
    patterns: [/\bstaff pick/i, /\brecommend/i, /\bcurated\b/i, /\bshelf talker/i, /\bwhat should i read\b/i, /\bsuggest/i],
  },
  {
    id: "selection",
    label: "Selection and inventory",
    patterns: [/\bused books?\b/i, /\brare\b/i, /\bvintage\b/i, /\bout of print\b/i, /\bselection\b/i, /\bstock\b/i, /\binventory\b/i, /\bpoetry\b/i, /\bsci[- ]?fi\b/i, /\bromance\b/i, /\bmanga\b/i, /\bcomics?\b/i],
  },
  {
    id: "online",
    label: "Online ordering and pickup",
    patterns: [/\bonline order/i, /\border online\b/i, /\bship(ping|ped)?\b/i, /\bdelivery\b/i, /\bcurbside\b/i, /\bpick ?up\b/i, /\bwebsite\b/i, /\bcheckout\b/i],
  },
  {
    id: "audiobooks",
    label: "Audiobooks and ebooks",
    patterns: [/\baudiobooks?\b/i, /\blibro\.fm\b/i, /\baudible\b/i, /\be ?books?\b/i, /\bkindle\b/i, /\bdigital\b/i],
  },
  {
    id: "price",
    label: "Price and value",
    patterns: [/\bprices?\b/i, /\bexpensive\b/i, /\bcheap\b/i, /\baffordable\b/i, /\bdiscount\b/i, /\bsale\b/i, /\bbargain\b/i, /\bdeal\b/i],
  },
  {
    id: "atmosphere",
    label: "Atmosphere and browsing",
    patterns: [/\bcozy\b/i, /\bcosy\b/i, /\bvibe\b/i, /\batmosphere\b/i, /\bquiet\b/i, /\bcharming\b/i, /\bcafe\b/i, /\bcoffee\b/i, /\bseating\b/i, /\bbrowse\b/i],
  },
  {
    id: "community",
    label: "Community and local identity",
    patterns: [/\bcommunity\b/i, /\bneighbou?rhood\b/i, /\bthird place\b/i, /\bbook club\b/i, /\bgather/i, /\blocal\b/i, /\bowners?\b/i, /\bstaff\b/i],
  },
  {
    id: "accessibility",
    label: "Accessibility and getting there",
    patterns: [/\bwheelchair\b/i, /\baccessible\b/i, /\baccessibility\b/i, /\bstairs\b/i, /\bparking\b/i, /\btransit\b/i, /\bbus\b/i, /\bbike\b/i, /\bentrance\b/i],
  },
  {
    id: "accuracy",
    label: "Listing accuracy and closures",
    patterns: [/\bwrong hours?\b/i, /\bpermanently closed\b/i, /\boutdated\b/i, /\bincorrect\b/i, /\bwrong address\b/i, /\bbroken link\b/i, /\bnot there\b/i, /\bclosed down\b/i, /\bno longer open\b/i],
  },
  {
    id: "app",
    label: "The app itself",
    patterns: [/\bapp\b/i, /\bios\b/i, /\bandroid\b/i, /\bmobile\b/i, /\bnotification/i, /\blog ?in\b/i, /\baccount\b/i, /\bsave[ds]?\b/i, /\bwish ?list\b/i, /\bsync\b/i, /\boffline\b/i, /\bbug\b/i, /\bcrash/i, /\bslow\b/i],
  },
  {
    id: "trust",
    label: "Trust, reviews and privacy",
    patterns: [/\breviews?\b/i, /\bratings?\b/i, /\bverified\b/i, /\bspam\b/i, /\bfake\b/i, /\bscam\b/i, /\bprivacy\b/i, /\bmoderation\b/i],
  },
  {
    id: "kids",
    label: "Children and young readers",
    patterns: [/\bkids?\b/i, /\bchildren\b/i, /\bya\b/i, /\byoung adult\b/i, /\bpicture book\b/i, /\bstorytime\b/i, /\bteen\b/i],
  },
  {
    id: "gifts",
    label: "Gifts and holidays",
    patterns: [/\bgifts?\b/i, /\bgift card\b/i, /\bholiday\b/i, /\bpresent\b/i, /\bchristmas\b/i],
  },
];

/** Theme ids present in a piece of text, most matches first. */
export function classifyThemes(text) {
  const value = String(text || "");
  const found = [];
  for (const theme of THEMES) {
    let matches = 0;
    for (const pattern of theme.patterns) {
      const global = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
      matches += [...value.matchAll(global)].length;
    }
    if (matches) found.push({ id: theme.id, label: theme.label, matches });
  }
  return found.sort((a, b) => b.matches - a.matches || a.id.localeCompare(b.id));
}

// The capture deliberately permits a period so a domain such as `Libro.fm`
// survives; the sentence cut happens afterwards, at a period followed by a
// space or the end of the line. Overlapping patterns are deduped by a key that
// removes leading pronouns, so "I need a way..." and "need a way..." collapse.
const REQUEST_PATTERNS = [
  /\b(?:i|we)\s+(?:really\s+|would\s+)?(?:wish|hope|want|need|would love|would like)\b[^!?\n]{4,200}/gi,
  /\bwould\s+(?:be\s+)?(?:great|nice|helpful|amazing|useful|awesome)\s+(?:if|to)\b[^!?\n]{4,200}/gi,
  /\b(?:please\s+add|can\s+you\s+add|could\s+you\s+add|add\s+support\s+for|there\s+should\s+be|is\s+there\s+a\s+way|why\s+isn'?t\s+there|needs?\s+(?:a|an|the)?\s*(?:way|option|filter|feature))\b[^!?\n]{2,200}/gi,
  /\b(?:feature request|suggestion|idea)\s*[:\-]\s*[^!?\n]{4,200}/gi,
];

function requestKey(value) {
  return String(value)
    .toLowerCase()
    .replace(/^(?:i|we)\s+(?:really\s+)?/, "")
    .replace(/^(?:please|kindly)\s+/, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Pull sentence-sized feature requests out of a review or post. */
export function extractFeatureRequests(text) {
  const value = String(text || "").replace(/\s+/g, " ");
  const requests = [];
  const seenKeys = [];
  for (const pattern of REQUEST_PATTERNS) {
    for (const match of value.matchAll(pattern)) {
      let cleaned = match[0];
      const sentenceEnd = cleaned.search(/[.!?](?:\s|$)/);
      if (sentenceEnd !== -1) cleaned = cleaned.slice(0, sentenceEnd);
      cleaned = cleaned
        .replace(/^[\s\-–—:]+/, "")
        .replace(/\s+/g, " ")
        .replace(/[.,;:!?]+$/, "")
        .trim()
        .slice(0, 220);
      if (cleaned.length < 12) continue;
      const key = requestKey(cleaned);
      if (!key) continue;
      if (seenKeys.some((seen) => seen.includes(key) || key.includes(seen))) continue;
      seenKeys.push(key);
      requests.push(cleaned);
      if (requests.length >= 3) return requests;
    }
  }
  return requests;
}

function textHash(value) {
  return createHash("sha1").update(String(value)).digest("hex").slice(0, 12);
}

function isoDate(value) {
  if (!value) return null;
  if (typeof value === "number" || /^\d{9,13}$/.test(String(value))) {
    const number = Number(value);
    const milliseconds = number > 10_000_000_000 ? number : number * 1000;
    const date = new Date(milliseconds);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/**
 * Normalise a CSV row, Reddit post or export record into the shared shape:
 * `{ id, source, text, rating, date, url }`. Author names are deliberately
 * dropped: they are personal data and the permalink is enough for a check.
 */
export function normalizeFeedbackRecord(raw, { source = "import" } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "").trim();
  const body =
    raw.text ?? raw.body ?? raw.review ?? raw.comment ?? raw.message ?? raw.content ?? raw.selftext ?? "";
  let text = [title, String(body || "")].filter(Boolean).join(". ").trim();
  text = text.replace(/\s+/g, " ").trim();
  if (text.length < 8) return null;
  if (/\[(removed|deleted)\]/i.test(text)) return null;

  // `score` is engagement on Reddit, so only explicit rating fields count.
  const ratingValue = raw.rating ?? raw.stars ?? raw.ratingValue;
  const rating =
    ratingValue !== null && ratingValue !== undefined && Number.isFinite(Number(ratingValue))
      ? Number(ratingValue)
      : null;
  const subreddit = raw.subreddit ? String(raw.subreddit).replace(/^r\//i, "") : null;
  const permalink = raw.permalink ? `https://www.reddit.com${raw.permalink}` : null;
  return {
    id: String(raw.id || raw.name || textHash(text)),
    source: raw.source || (subreddit ? `reddit:r/${subreddit}` : source),
    text,
    rating: rating !== null && rating >= 1 && rating <= 5 ? rating : null,
    date: isoDate(raw.date ?? raw.created_at ?? raw.created_utc ?? raw.timestamp),
    url: raw.url || raw.link || permalink || null,
  };
}

/** One paragraph per record, with sentiment, themes and requests attached. */
export function analyzeFeedback(items) {
  const analyzed = [];
  for (const item of items) {
    const record = item.text ? item : normalizeFeedbackRecord(item);
    if (!record) continue;
    analyzed.push({
      ...record,
      sentiment: scoreSentiment(record.text, record.rating),
      themes: classifyThemes(record.text),
      requests: extractFeatureRequests(record.text),
    });
  }
  return analyzed;
}

function average(values) {
  if (!values.length) return null;
  return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(3));
}

function pickExamples(rows, direction, limit = 2) {
  const sorted = [...rows].sort((a, b) =>
    direction === "negative"
      ? a.sentiment.score - b.sentiment.score
      : b.sentiment.score - a.sentiment.score,
  );
  const seen = new Set();
  const examples = [];
  for (const row of sorted) {
    const key = row.text.toLowerCase().slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key);
    examples.push({
      text: row.text.length > 240 ? `${row.text.slice(0, 237)}...` : row.text,
      source: row.source,
      url: row.url,
      date: row.date,
      score: row.sentiment.score,
    });
    if (examples.length >= limit) break;
  }
  return examples;
}

/**
 * Aggregate analyzed feedback into themes, requests, sources, months and
 * ratings. Everything is derived from the input; nothing is invented.
 */
export function summarizeFeedback(items) {
  const rows = analyzeFeedback(items);
  const total = rows.length;
  const byTheme = new Map();
  for (const row of rows) {
    for (const theme of row.themes) {
      if (!byTheme.has(theme.id)) {
        byTheme.set(theme.id, {
          id: theme.id,
          label: theme.label,
          count: 0,
          scores: [],
          requests: 0,
          rows: [],
        });
      }
      const entry = byTheme.get(theme.id);
      entry.count += 1;
      entry.scores.push(row.sentiment.score);
      entry.requests += row.requests.length;
      entry.rows.push(row);
    }
  }

  const themes = [...byTheme.values()]
    .map((entry) => ({
      id: entry.id,
      label: entry.label,
      count: entry.count,
      share: total ? Number(((entry.count / total) * 100).toFixed(1)) : 0,
      averageScore: average(entry.scores),
      negative: entry.rows.filter((row) => row.sentiment.label === "negative").length,
      requests: entry.requests,
      examples: {
        negative: pickExamples(entry.rows.filter((row) => row.sentiment.label === "negative"), "negative"),
        positive: pickExamples(entry.rows.filter((row) => row.sentiment.label === "positive"), "positive", 1),
      },
    }))
    .sort((a, b) => b.count - a.count || a.averageScore - b.averageScore);

  const requestMap = new Map();
  for (const row of rows) {
    for (const request of row.requests) {
      const key = request.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
      if (!requestMap.has(key)) {
        requestMap.set(key, {
          request,
          count: 0,
          themes: new Set(),
          rows: [],
        });
      }
      const entry = requestMap.get(key);
      entry.count += 1;
      for (const theme of row.themes) entry.themes.add(theme.id);
      entry.rows.push(row);
    }
  }
  const requests = [...requestMap.values()]
    .map((entry) => ({
      request: entry.request,
      count: entry.count,
      themes: [...entry.themes],
      averageScore: average(entry.rows.map((row) => row.sentiment.score)),
      example: entry.rows[0]
        ? { source: entry.rows[0].source, url: entry.rows[0].url, date: entry.rows[0].date }
        : null,
    }))
    .sort((a, b) => b.count - a.count || a.averageScore - b.averageScore)
    .slice(0, 40);

  const sourceMap = new Map();
  for (const row of rows) {
    if (!sourceMap.has(row.source)) sourceMap.set(row.source, { source: row.source, count: 0, scores: [], negative: 0 });
    const entry = sourceMap.get(row.source);
    entry.count += 1;
    entry.scores.push(row.sentiment.score);
    if (row.sentiment.label === "negative") entry.negative += 1;
  }
  const sources = [...sourceMap.values()]
    .map((entry) => ({
      source: entry.source,
      count: entry.count,
      averageScore: average(entry.scores),
      negativeShare: Number(((entry.negative / entry.count) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.count - a.count);

  const monthMap = new Map();
  for (const row of rows) {
    if (!row.date) continue;
    const month = row.date.slice(0, 7);
    if (!monthMap.has(month)) monthMap.set(month, { month, count: 0, scores: [] });
    const entry = monthMap.get(month);
    entry.count += 1;
    entry.scores.push(row.sentiment.score);
  }
  const byMonth = [...monthMap.values()]
    .map((entry) => ({ month: entry.month, count: entry.count, averageScore: average(entry.scores) }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const ratings = rows.map((row) => row.rating).filter((value) => value !== null);
  const distribution = {};
  for (const rating of ratings) distribution[rating] = (distribution[rating] || 0) + 1;

  return {
    total,
    analyzed: rows,
    positive: rows.filter((row) => row.sentiment.label === "positive").length,
    neutral: rows.filter((row) => row.sentiment.label === "neutral").length,
    negative: rows.filter((row) => row.sentiment.label === "negative").length,
    averageScore: average(rows.map((row) => row.sentiment.score)),
    themes,
    requests,
    sources,
    byMonth,
    ratings: {
      count: ratings.length,
      average: average(ratings),
      distribution,
    },
  };
}

/** Reddit's official search endpoint, used with an OAuth token. */
export function redditSearchUrl({ subreddit, query, limit = 100, time = "year", sort = "relevance" }) {
  const params = new URLSearchParams({
    q: query,
    restrict_sr: "1",
    sort,
    t: time,
    limit: String(Math.min(100, Math.max(1, limit))),
    raw_json: "1",
  });
  return `https://oauth.reddit.com/r/${encodeURIComponent(subreddit)}/search?${params}`;
}

/** Map a Reddit listing response to feedback records, skipping removed bodies. */
export function redditListingToFeedback(json, { subreddit, query = null } = {}) {
  const children = json?.data?.children;
  if (!Array.isArray(children)) return [];
  const records = [];
  for (const child of children) {
    const data = child?.data;
    if (!data || data.stickied) continue;
    const record = normalizeFeedbackRecord(
      {
        id: data.name || data.id,
        title: data.title,
        selftext: data.selftext,
        subreddit: data.subreddit || subreddit,
        permalink: data.permalink,
        created_utc: data.created_utc,
        url: data.url?.startsWith("https://www.reddit.com") ? data.url : null,
      },
      { source: `reddit:r/${subreddit}` },
    );
    if (!record) continue;
    record.query = query;
    record.engagement = Number(data.score) || 0;
    record.comments = Number(data.num_comments) || 0;
    records.push(record);
  }
  return records;
}

/** Combine feedback from several exports without duplicate ids. */
export function mergeFeedbackItems(lists) {
  const seen = new Set();
  const merged = [];
  for (const list of lists) {
    for (const item of list) {
      const id = `${item.source}|${item.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      merged.push(item);
    }
  }
  return merged;
}
