import test from "node:test";
import assert from "node:assert/strict";
import {
  EXPORTED_FIELDS,
  csvEscape,
  decodeCfEmail,
  directoryDigest,
  extractEmails,
  extractSocials,
  findContactLinks,
  findContactLinksInSitemap,
  haversineMeters,
  isChain,
  isTransientError,
  isUsableEmail,
  loadStateShapes,
  mergeDuplicates,
  normalizeName,
  normalizeOvertureRecord,
  normalizeState,
  normalizeUrl,
  parseAddress,
  parseOutreachLog,
  pickBestEmail,
  robotsAllows,
  sqlValue,
  stateForPoint,
  toCsv,
} from "../scripts/lib/directory.mjs";

test("normalises US state names, codes and common abbreviations", () => {
  assert.equal(normalizeState("California"), "CA");
  assert.equal(normalizeState("calif."), "CA");
  assert.equal(normalizeState("ny"), "NY");
  assert.equal(normalizeState("N.Y."), "NY");
  assert.equal(normalizeState("District of Columbia"), "DC");
  assert.equal(normalizeState("Ontario"), null);
  assert.equal(normalizeState(""), null);
  assert.equal(normalizeState(undefined), null);
});

test("splits OSM address tags", () => {
  assert.deepEqual(
    parseAddress({
      "addr:housenumber": "42",
      "addr:street": "Main Street",
      "addr:unit": "2B",
      "addr:city": "Brooklyn",
      "addr:state": "New York",
      "addr:postcode": "11201",
    }),
    {
      street: "42 Main Street",
      unit: "2B",
      city: "Brooklyn",
      state: "NY",
      postcode: "11201",
    },
  );
  assert.deepEqual(parseAddress({}), {
    street: null,
    unit: null,
    city: null,
    state: null,
    postcode: null,
  });
});

test("flags chains by brand tag or known name", () => {
  assert.equal(isChain({ brand: "Barnes & Noble" }, "Barnes & Noble"), true);
  assert.equal(isChain({}, "Barnes & Noble #2214"), true);
  assert.equal(isChain({}, "Half Price Books"), true);
  assert.equal(isChain({}, "Mardel Christian and Education"), true);
  assert.equal(isChain({}, "Calendar Club"), true);
  assert.equal(isChain({ brand: "Books Inc. in Alameda" }, "Books Inc."), true);
  assert.equal(isChain({ "brand:wikidata": "Q123" }, "Corner Books"), true);
  assert.equal(isChain({}, "Pioneer Bookstore", "https://www.bkstr.com/x"), true);
  assert.equal(isChain({}, "Friends of the Library Used Books"), true);
  assert.equal(isChain({}, "Brookline Booksmith", "https://brooklinebooksmith.com"), false);
});

test("normalises names for duplicate grouping", () => {
  assert.equal(normalizeName("The Corner Bookstore!"), "corner bookstore");
  assert.equal(normalizeName("Books & Company"), "books and company");
  assert.equal(normalizeName("  "), "");
});

test("merges same-name listings only when they are close together", () => {
  const base = {
    city: "Portland",
    state: "OR",
    street: null,
    unit: null,
    postcode: null,
    phone: null,
    email: null,
    instagram: null,
    facebook: null,
    openingHours: null,
    website: null,
    checkedAt: null,
    isIndie: 1,
  };
  const a = { ...base, id: "osm-node-1", name: "Cedar Books", lat: 45.52, lon: -122.68, website: "https://cedar.example" };
  const b = { ...base, id: "osm-way-2", name: "Cedar Books", lat: 45.5204, lon: -122.68, email: "hi@cedar.example" };
  const c = { ...base, id: "osm-node-3", name: "Cedar Books", lat: 45.62, lon: -122.68 };

  const { records, mergedCount } = mergeDuplicates([a, b, c], { meters: 150 });
  assert.equal(records.length, 2);
  assert.equal(mergedCount, 1);

  const merged = records.find((record) => record.mergedCount === 2);
  assert.equal(merged.website, "https://cedar.example");
  assert.equal(merged.email, "hi@cedar.example");
  assert.equal(merged.lat, 45.52);
  assert.deepEqual(merged.mergedIds, ["osm-way-2"]);
  assert.ok(records.some((record) => record.id === "osm-node-3" && !record.mergedCount));
});

test("reclassifies a merged shop when the surviving record has a chain website", () => {
  const base = {
    city: "Portland",
    state: "OR",
    street: null,
    unit: null,
    postcode: null,
    phone: null,
    email: null,
    instagram: null,
    facebook: null,
    openingHours: null,
    website: null,
    checkedAt: null,
    isIndie: 1,
  };
  const independent = { ...base, id: "osm-node-1", name: "Pioneer Bookstore", lat: 45.52, lon: -122.68 };
  const campus = {
    ...base,
    id: "osm-way-2",
    name: "Pioneer Bookstore",
    lat: 45.5204,
    lon: -122.68,
    website: "https://www.bkstr.com/pioneer",
  };
  const { records } = mergeDuplicates([independent, campus], { meters: 150 });
  assert.equal(records.length, 1);
  assert.equal(records[0].isIndie, 0);
});

test("extracts business emails and discards asset and placeholder addresses", () => {
  const html = `
    <a href="mailto:info@shop.example">Email us</a>
    <p>events@shop.example</p>
    <img src="logo@2x.png">
    <p>abc123@sentry.io</p>
    <p>hello@example.com</p>
    <p>INFO@SHOP.EXAMPLE</p>
  `;
  assert.deepEqual(extractEmails(html).sort(), ["events@shop.example", "info@shop.example"]);
});

test("prefers a same-domain inbox over a personal address", () => {
  assert.equal(
    pickBestEmail(["owner@gmail.example", "info@shop.example"], "shop.example"),
    "info@shop.example",
  );
  assert.equal(pickBestEmail(["noreply@shop.example", "hello@shop.example"], "shop.example"), "hello@shop.example");
});

test("extracts social profiles without share links", () => {
  const html = `
    <a href="https://www.instagram.com/cedarbooks/?igsh=abc">IG</a>
    <a href="https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fcedar.example">Share</a>
    <a href="https://www.facebook.com/cedarbooks">FB</a>
    <a href="https://www.facebook.com/pages/Cedar-Books/123">Pages</a>
    <a href="https://www.facebook.com/profile.php?id=100064123456789">Profile</a>
    <a href="https://www.facebook.com/cedarbooks/posts/123">Post</a>
    <a href="https://www.instagram.com/cedarbooks/reel/ABC">Reel</a>
  `;
  assert.deepEqual(extractSocials(html), {
    instagram: ["https://www.instagram.com/cedarbooks"],
    facebook: [
      "https://www.facebook.com/cedarbooks",
      "https://www.facebook.com/pages/Cedar-Books/123",
      "https://www.facebook.com/profile.php?id=100064123456789",
    ],
  });
});

test("finds same-host contact pages and ignores unrelated links", () => {
  const html = `
    <a href="/contact">Contact us</a>
    <a href="https://other.example/contact">Elsewhere</a>
    <a href="/about">About the shop</a>
    <a href="/blog">Blog</a>
    <a href="/events.ics">Calendar</a>
  `;
  assert.deepEqual(findContactLinks(html, "https://cedar.example/"), [
    "https://cedar.example/contact",
    "https://cedar.example/about",
  ]);
});

test("finds contact pages across www and apex hosts", () => {
  assert.deepEqual(
    findContactLinks('<a href="https://shop.example/contact">Contact</a>', "https://www.shop.example/"),
    ["https://shop.example/contact"],
  );
  assert.deepEqual(
    findContactLinks('<a href="https://www.shop.example/about">About</a>', "https://shop.example/"),
    ["https://www.shop.example/about"],
  );
});

test("honours robots.txt allow and disallow rules with crawl delay", () => {
  const robots = [
    "User-agent: *",
    "Disallow: /admin",
    "Allow: /admin/public",
    "Crawl-delay: 2",
  ].join("\n");
  assert.equal(robotsAllows(robots, "/admin/private").allowed, false);
  assert.equal(robotsAllows(robots, "/admin/public/notice").allowed, true);
  assert.equal(robotsAllows(robots, "/books").allowed, true);
  assert.equal(robotsAllows(robots, "/books").crawlDelay, 2);
});

test("prefers a specific user-agent group over the wildcard", () => {
  const robots = ["User-agent: bookloop", "Disallow: /", "", "User-agent: *", "Allow: /"].join("\n");
  assert.equal(robotsAllows(robots, "/shop", "bookloop/0.3").allowed, false);
  assert.equal(robotsAllows(robots, "/shop", "otherbot").allowed, true);
});

test("escapes CSV fields and builds a header row", () => {
  assert.equal(csvEscape('Books, Inc. "The"'), '"Books, Inc. ""The"""');
  const csv = toCsv(
    [
      { name: "Cedar Books", city: "Portland" },
      { name: "A, B & C", city: "New\nYork" },
    ],
    [
      { key: "name", label: "name" },
      { key: "city", label: "city" },
    ],
  );
  assert.equal(csv, 'name,city\nCedar Books,Portland\n"A, B & C","New\nYork"\n');
});

test("normalises websites and rejects non-http values", () => {
  assert.equal(normalizeUrl("cedar.example"), "https://cedar.example");
  assert.equal(normalizeUrl("https://cedar.example/"), "https://cedar.example");
  assert.equal(normalizeUrl("mailto:hi@cedar.example"), null);
  assert.equal(normalizeUrl(""), null);
});

test("computes distances for duplicate detection", () => {
  assert.equal(haversineMeters({ lat: 45.52, lon: -122.68 }, { lat: 45.52, lon: -122.68 }), 0);
  const oneDegree = haversineMeters({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
  assert.ok(oneDegree > 111_000 && oneDegree < 111_400, `unexpected ${oneDegree}`);
});

test("infers a state from coordinates inside simplified boundaries", () => {
  const square = (name, [minLon, minLat, maxLon, maxLat]) => ({
    type: "Feature",
    properties: { name },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [minLon, minLat],
          [maxLon, minLat],
          [maxLon, maxLat],
          [minLon, maxLat],
          [minLon, minLat],
        ],
      ],
    },
  });
  const shapes = loadStateShapes({
    type: "FeatureCollection",
    features: [
      square("New York", [-80, 40, -72, 45]),
      square("New Jersey", [-76, 38.5, -73.5, 40]),
    ],
  });
  assert.equal(shapes.length, 2);
  assert.equal(stateForPoint(40.7, -74, shapes), "NY");
  assert.equal(stateForPoint(39.5, -74.5, shapes), "NJ");
  assert.equal(stateForPoint(30, -74, shapes), null);
  assert.equal(stateForPoint(40.7, -74, []), null);
});

test("rejects template and vendor email addresses", () => {
  assert.equal(isUsableEmail("hi@mystore.com"), false);
  assert.equal(isUsableEmail("team@latofonts.com"), false);
  assert.equal(isUsableEmail("info@bookshop.com"), true);
  assert.equal(isUsableEmail("info@googlemail.com"), true);
  assert.equal(isUsableEmail("not-an-email"), false);
  assert.equal(isUsableEmail(null), false);
});

test("digests row content rather than row order", () => {
  const rows = [
    { id: "a", email: "a@x.com", website: "https://a.com", phone: "1", name: "A", isIndie: 1 },
    { id: "b", email: null, website: null, phone: null, name: "B", isIndie: 0 },
  ];
  assert.equal(directoryDigest(rows), directoryDigest([...rows].reverse()));
  const changedEmail = rows.map((row) => (row.id === "a" ? { ...row, email: "other@x.com" } : row));
  assert.notEqual(directoryDigest(changedEmail), directoryDigest(rows));
  const changedCity = rows.map((row) => (row.id === "a" ? { ...row, city: "Elsewhere" } : row));
  assert.notEqual(directoryDigest(changedCity), directoryDigest(rows));
});

test("reads Census-style NAME properties and territory names", () => {
  const square = (properties, [minLon, minLat, maxLon, maxLat]) => ({
    type: "Feature",
    properties,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [minLon, minLat],
          [maxLon, minLat],
          [maxLon, maxLat],
          [minLon, maxLat],
          [minLon, minLat],
        ],
      ],
    },
  });
  const shapes = loadStateShapes({
    type: "FeatureCollection",
    features: [
      square({ NAME: "New York" }, [-80, 40, -72, 45]),
      square({ NAME: "Puerto Rico" }, [-67.5, 17.8, -65.2, 18.6]),
      square({ NAME: "Guam" }, [144.6, 13.2, 145, 13.7]),
    ],
  });
  assert.equal(stateForPoint(40.7, -74, shapes), "NY");
  assert.equal(stateForPoint(18.2, -66.2, shapes), "PR");
  assert.equal(stateForPoint(13.4, 144.8, shapes), "GU");
});

test("quotes SQL literals safely", () => {
  assert.equal(sqlValue("O'Hara Books"), "'O''Hara Books'");
  assert.equal(sqlValue(null), "NULL");
  assert.equal(sqlValue(42.5), "42.5");
  assert.equal(sqlValue(1), "1");
});

test("frees shops whose only outreach row was released", () => {
  const log = [
    "id,status,queued_at,email,name",
    "osm-node-1,released,2026-01-01,one@shop.example,Cedar Books",
    "osm-node-2,queued,2026-01-01,two@shop.example,Elm Books",
    "osm-node-3,released,2026-01-02,two@shop.example,Elm Books",
  ].join("\r\n");
  const { ids, emails } = parseOutreachLog(log);
  assert.equal(ids.has("osm-node-1"), false);
  assert.equal(ids.has("osm-node-2"), true);
  assert.equal(emails.has("one@shop.example"), false);
  assert.equal(emails.has("two@shop.example"), true);
});

test("retries transient crawl failures but not permanent ones", () => {
  assert.equal(isTransientError("error:fetch failed"), true);
  assert.equal(isTransientError("error:HTTP 429"), true);
  assert.equal(isTransientError("error:HTTP 503"), true);
  assert.equal(isTransientError("error:The operation was aborted due to timeout"), true);
  assert.equal(isTransientError("error:HTTP 403"), false);
  assert.equal(isTransientError("error:HTTP 404"), false);
  assert.equal(isTransientError("robots"), false);
});

test("keeps the exported column list unique and covers contact freshness", () => {
  const keys = EXPORTED_FIELDS.map((field) => field.key);
  const columns = EXPORTED_FIELDS.map((field) => field.column);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(new Set(columns).size, columns.length);
  assert.ok(columns.includes("enriched_at"));
  assert.ok(columns.includes("email_source"));
  assert.ok(columns.includes("description"));
  assert.ok(columns.includes("source"));
  assert.ok(columns.includes("osm_type"));
});


test("decodes Cloudflare email obfuscation", () => {
  assert.equal(decodeCfEmail("2a43444c456a5942455a044f524b475a464f"), "info@shop.example");
  assert.equal(decodeCfEmail(""), null);
  assert.equal(decodeCfEmail("not-hex"), null);
});

test("finds bracketed and Cloudflare-obfuscated addresses in HTML", () => {
  const html = `
    <a href="/cdn-cgi/l/email-protection#2a43444c456a5942455a044f524b475a464f">Email us</a>
    <p>orders [at] cedar [dot] example</p>
  `;
  assert.deepEqual(extractEmails(html).sort(), ["info@shop.example", "orders@cedar.example"]);
});

test("finds contact pages in a sitemap and stays on the same site", () => {
  const xml = `<?xml version="1.0"?><urlset>
    <url><loc>https://cedar.example/contact-us</loc></url>
    <url><loc>https://cedar.example/blog/new-arrivals</loc></url>
    <url><loc>https://other.example/about</loc></url>
  </urlset>`;
  assert.deepEqual(findContactLinksInSitemap(xml, "https://www.cedar.example/"), [
    "https://cedar.example/contact-us",
  ]);
});

test("normalises an Overture place and keeps its dataset provenance", () => {
  const record = normalizeOvertureRecord(
    {
      id: "abc",
      name: "Cedar Books",
      lat: 45.52,
      lon: -122.68,
      websites: ["cedar.example/"],
      phones: ["+1 503 555 1212"],
      emails: ["HI@CEDAR.EXAMPLE"],
      socials: ["https://instagram.com/cedarbooks"],
      street: "1 Main St",
      city: "Portland",
      region: "US-OR",
      postcode: "97201",
      brand: null,
    },
    null,
    "2026-11-18.0",
  );
  assert.equal(record.id, "overture-abc");
  assert.equal(record.state, "OR");
  assert.equal(record.website, "https://cedar.example");
  assert.equal(record.email, "hi@cedar.example");
  assert.equal(record.emailSource, "overture");
  assert.equal(record.instagram, "https://instagram.com/cedarbooks");
  assert.equal(record.isIndie, 1);
  assert.equal(record.checkedAt, null);
  assert.equal(
    normalizeOvertureRecord({ id: "closed", name: "Closed Books", lat: 1, lon: 1, operatingStatus: "permanently_closed" }),
    null,
  );
  assert.equal(
    normalizeOvertureRecord({ id: "fair", name: "Scholastic Book Fairs", lat: 1, lon: 1 }),
    null,
  );
  assert.equal(
    normalizeOvertureRecord({ id: "adult", name: "Downtown Adult Books", lat: 1, lon: 1 }),
    null,
  );
  assert.equal(
    normalizeOvertureRecord({ id: "generic", name: "Bookstore", lat: 1, lon: 1 }),
    null,
  );
});

test("keeps both sources when an OSM and Overture listing merge", () => {
  const base = {
    city: "Portland",
    state: "OR",
    street: null,
    unit: null,
    postcode: null,
    phone: null,
    email: null,
    instagram: null,
    facebook: null,
    openingHours: null,
    website: null,
    checkedAt: null,
    isIndie: 1,
    brand: null,
  };
  const osm = {
    ...base,
    id: "osm-node-1",
    name: "Cedar Books",
    lat: 45.52,
    lon: -122.68,
    source: "osm",
    sourceUrl: "https://www.openstreetmap.org/node/1",
    website: "https://cedar.example",
    emailSource: null,
  };
  const overture = {
    ...base,
    id: "overture-abc",
    name: "Cedar Books",
    lat: 45.5202,
    lon: -122.68,
    email: "hi@cedar.example",
    emailSource: "overture",
    brand: "Books Inc. in Alameda",
    source: "overture",
    sourceUrl: "https://explore.overturemaps.org/",
  };
  const { records } = mergeDuplicates([osm, overture]);
  assert.equal(records.length, 1);
  assert.equal(records[0].source, "osm+overture");
  assert.equal(records[0].sourceUrl, "https://www.openstreetmap.org/node/1");
  assert.equal(records[0].email, "hi@cedar.example");
  assert.equal(records[0].emailSource, "overture");
  assert.equal(records[0].isIndie, 0);
});
