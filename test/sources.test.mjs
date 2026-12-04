import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "../scripts/lib/directory.mjs";
import {
  benchmarkRatio,
  buildCityCoverage,
  buildStateCoverage,
  buildWorkQueue,
  censusAddressCsv,
  normalizeSocial,
  normalizeSourceRecord,
  parseCensusGeocodeResponse,
  parseQcewStateCsv,
  sourceSlug,
  validateImportedRecord,
} from "../scripts/lib/sources.mjs";

test("parses CSV with quoted commas, newlines, doubled quotes and a BOM", () => {
  const text =
    '\uFEFFname,city,note\r\n"Cedar, Books",Portland,"He said ""hello"""\r\nElm Books,"New\nYork",\r\n';
  assert.deepEqual(parseCsv(text), [
    { name: "Cedar, Books", city: "Portland", note: 'He said "hello"' },
    { name: "Elm Books", city: "New\nYork", note: "" },
  ]);
  assert.deepEqual(parseCsv(""), []);
});

test("slugifies a source name and rejects unusable ones", () => {
  assert.equal(sourceSlug("CALIBA Member List"), "caliba-member-list");
  assert.equal(sourceSlug("  PNBA  "), "pnba");
  assert.throws(() => sourceSlug("a"));
  assert.throws(() => sourceSlug("///"));
});

test("normalises a permitted member-list row and keeps a stable id", () => {
  const meta = {
    source: "caliba",
    sourceUrl: "https://www.caliba.org/members",
    checkedAt: "2026-12-04",
  };
  const raw = {
    "Store Name": "Cedar Books",
    Address: "1 Main St",
    City: "Portland",
    State: "Oregon",
    Zip: "97201",
    latitude: "45.52",
    longitude: "-122.68",
    Website: "cedar.example/",
    Email: "HI@CEDAR.EXAMPLE",
    Instagram: "@cedarbooks",
    "Is Indie": "yes",
  };
  const first = normalizeSourceRecord(raw, meta);
  const second = normalizeSourceRecord(raw, meta);
  assert.equal(first.reason, null);
  assert.match(first.record.id, /^caliba-[a-f0-9]{12}$/);
  assert.equal(first.record.id, second.record.id);
  assert.equal(first.record.state, "OR");
  assert.equal(first.record.email, "hi@cedar.example");
  assert.equal(first.record.emailSource, "source:caliba");
  assert.equal(first.record.instagram, "https://www.instagram.com/cedarbooks");
  assert.equal(first.record.website, "https://cedar.example");
  assert.equal(first.record.isIndie, 1);
  assert.equal(first.record.source, "caliba");
  assert.equal(first.record.sourceUrl, meta.sourceUrl);
  assert.equal(first.record.checkedAt, "2026-12-04");
});

test("classifies a chain in an imported list and rejects unusable rows", () => {
  const meta = { source: "test" };
  assert.equal(
    normalizeSourceRecord({ name: "Barnes & Noble #12", lat: 40.7, lon: -74 }, meta).record.isIndie,
    0,
  );
  assert.equal(normalizeSourceRecord({ city: "Portland", state: "OR" }, meta).reason, "missing-name");
  assert.equal(
    normalizeSourceRecord({ name: "Cedar Books", city: "Portland" }, meta).reason,
    "missing-state-and-coordinates",
  );
  assert.equal(
    normalizeSourceRecord({ name: "Cedar Books", lat: 48.8, lon: 2.3 }, meta).reason,
    "outside-us",
  );
});

test("accepts a bare social handle and rejects a non-profile value", () => {
  assert.equal(normalizeSocial("@strandbookstore", "instagram.com"), "https://www.instagram.com/strandbookstore");
  assert.equal(
    normalizeSocial("https://facebook.com/strandbookstore?ref=page", "facebook.com"),
    "https://facebook.com/strandbookstore",
  );
  assert.equal(normalizeSocial("two words", "instagram.com"), null);
  assert.equal(normalizeSocial("", "instagram.com"), null);
});

test("builds a Census geocoder batch and parses matches", () => {
  const { csv, ids, skipped } = censusAddressCsv([
    { id: "a", street: "1 Main St", city: "Portland", state: "OR", postcode: "97201" },
    { id: "b", street: "2 Oak, Apt 3", city: "Portland", state: "OR", postcode: "97202" },
    { id: "c", city: "Portland", state: "OR" },
  ]);
  assert.equal(ids.length, 2);
  assert.equal(skipped.length, 1);
  assert.match(csv, /^a,1 Main St,Portland,OR,97201/m);
  assert.match(csv, /"2 Oak, Apt 3"/);
  const parsed = parseCensusGeocodeResponse(
    [
      '"a","1 MAIN ST, PORTLAND, OR, 97201","Match","Exact","1 MAIN ST, PORTLAND, OR, 97201","-122.68,45.52","123","L"',
      '"b","2 OAK","No_Match"',
    ].join("\n"),
  );
  assert.equal(parsed.matched.get("a").lat, 45.52);
  assert.equal(parsed.matched.get("a").lon, -122.68);
  assert.equal(parsed.noMatch.length, 1);
});

test("parses the BLS QCEW state rows and ignores county and public rows", () => {
  const csv = [
    "area_fips,own_code,agglvl_code,qtrly_estabs,year,qtr",
    "01000,5,58,101,2025,2",
    "06000,5,58,756,2025,2",
    "06075,5,78,20,2025,2",
    "06000,1,58,999,2025,2",
    "72000,5,58,12,2025,2",
  ].join("\n");
  const parsed = parseQcewStateCsv(csv);
  assert.equal(parsed.total, 869);
  assert.equal(parsed.states.find((row) => row.state === "CA").establishments, 756);
  assert.equal(parsed.states.find((row) => row.state === "AL").establishments, 101);
  assert.equal(parsed.states.find((row) => row.state === "PR").establishments, 12);
  assert.equal(parsed.period, "2025/2");
  assert.equal(benchmarkRatio(10, 4), 2.5);
  assert.equal(benchmarkRatio(10, 0), null);
});

test("builds state coverage with contact, freshness, duplicate and benchmark fields", () => {
  const now = new Date("2026-12-04T00:00:00Z").getTime();
  const base = {
    state: "CA",
    city: "Los Angeles",
    lat: 34.05,
    lon: -118.24,
    phone: null,
    instagram: null,
    facebook: null,
    website: null,
    email: null,
    emailSource: null,
    enrichedAt: null,
    isIndie: 1,
  };
  const records = [
    { ...base, id: "a", name: "Cedar Books", city: null, enrichedAt: "2025-01-01T00:00:00Z" },
    {
      ...base,
      id: "b",
      name: "Elm Books",
      website: "https://elm.example",
      email: "hi@elm.example",
      emailSource: "overture",
    },
    {
      ...base,
      id: "c",
      name: "Chain Books",
      website: "https://chain.example",
      email: "hi@chain.example",
      emailSource: "homepage",
      isIndie: 0,
    },
    { ...base, id: "d", name: "Maple Books", state: "NY", city: "New York", lat: 40.7, lon: -74 },
  ];
  const rows = buildStateCoverage(records, { byState: { CA: { establishments: 2 } } }, { now });
  const ca = rows.find((row) => row.state === "CA");
  assert.equal(ca.listings, 3);
  assert.equal(ca.indie, 2);
  assert.equal(ca.chain, 1);
  assert.equal(ca.withEmail, 2);
  assert.equal(ca.datasetEmails, 1);
  assert.equal(ca.siteFoundEmails, 1);
  assert.equal(ca.reachable, 2);
  assert.equal(ca.indieWithoutContact, 1);
  assert.equal(ca.noWebsiteIndie, 1);
  assert.equal(ca.missingCity, 1);
  assert.equal(ca.staleEnriched, 1);
  assert.equal(ca.benchmark, 2);
  assert.equal(ca.ratio, 1.5);
  assert.equal(ca.gapScore, 8);
  assert.equal(rows[0].state, "CA");
  const ny = rows.find((row) => row.state === "NY");
  assert.equal(ny.indieWithoutContact, 1);
  assert.equal(ny.gapScore, 5);
});

test("counts same-name groups in one city for duplicate review", () => {
  const base = {
    state: "OR",
    city: "Portland",
    lat: 45.52,
    lon: -122.68,
    isIndie: 1,
    website: "https://cedar.example",
    email: null,
    phone: null,
  };
  const rows = buildStateCoverage([
    { ...base, id: "a", name: "Cedar Books" },
    { ...base, id: "b", name: "Cedar Books" },
    { ...base, id: "c", name: "Cedar Books", city: "Eugene" },
  ]);
  assert.equal(rows[0].duplicateReviewGroups, 1);
});

test("builds a city view only for places above the row threshold", () => {
  const record = (id, city, email = null) => ({
    id,
    name: `Shop ${id}`,
    city,
    state: "OR",
    lat: 45.5,
    lon: -122.6,
    isIndie: 1,
    email,
    emailSource: email ? "overture" : null,
    website: null,
    phone: null,
  });
  const cities = buildCityCoverage(
    [record("a", "Portland"), record("b", "Portland"), record("c", "Eugene")],
    { minListings: 2 },
  );
  assert.equal(cities.length, 1);
  assert.equal(cities[0].city, "Portland");
  assert.equal(cities[0].listings, 2);
});

test("builds a row-level work queue and skips site-found emails and chains", () => {
  const base = {
    state: "OR",
    city: "Portland",
    lat: 45.52,
    lon: -122.68,
    isIndie: 1,
    website: null,
    email: null,
    emailSource: null,
    phone: null,
    instagram: null,
    facebook: null,
    source: "osm",
    sourceUrl: "https://www.openstreetmap.org/node/1",
  };
  const queue = buildWorkQueue(
    [
      { ...base, id: "a", name: "No Contact Books" },
      { ...base, id: "b", name: "Site Books", website: "https://site.example" },
      {
        ...base,
        id: "c",
        name: "Already Found",
        website: "https://found.example",
        email: "hi@found.example",
        emailSource: "contact-page",
      },
      {
        ...base,
        id: "d",
        name: "Dataset Email Books",
        website: "https://data.example",
        email: "hi@data.example",
        emailSource: "overture",
      },
      { ...base, id: "e", name: "Chain Books", isIndie: 0, website: "https://chain.example" },
    ],
    { limit: 10 },
  );
  assert.equal(queue.length, 3);
  // Cheapest action first: crawlable site, then a dataset address to verify,
  // then the shop that needs manual research.
  assert.equal(queue[0].reason, "crawl-for-email");
  assert.equal(queue[1].reason, "verify-dataset-email");
  assert.equal(queue[2].reason, "no-contact-channel");
  assert.equal(queue[2].id, "a");
  assert.ok(!queue.some((row) => row.id === "c" || row.id === "e"));
});

test("validates an already-normalised supplemental record", () => {
  const meta = { source: "caliba" };
  const good = { id: "caliba-1", name: "Cedar Books", lat: 45.52, lon: -122.68 };
  assert.equal(validateImportedRecord(good, meta), null);
  assert.equal(validateImportedRecord({ ...good, id: "other-1" }, meta), "bad-id");
  assert.equal(validateImportedRecord({ ...good, lat: null }, meta), "missing-coordinates");
  assert.equal(validateImportedRecord({ ...good, lat: 48.8, lon: 2.3 }, meta), "outside-us");
  assert.equal(validateImportedRecord({ ...good, name: "" }, meta), "missing-name");
});
