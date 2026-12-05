# Data sources: what to harvest, what to ask for, and what to leave alone

Research and implementation notes, December 2026. This is the answer to "can we scrape
more bookstores?" — mostly **no, and we do not need to**. The directory already has more
listings than the official count of private book retailers. The constraint is verified
contactability, not row count.

## The number that changes the plan

The BLS Quarterly Census of Employment and Wages (QCEW) counts **7,843 private
book-retailer and news-dealer establishments** in the United States in 2025 Q2
(NAICS 459210). The directory has **19,151 listings** — **2.44×** the benchmark.

That does not mean the directory is "better". QCEW excludes non-employers and
public/university stores and includes news dealers, so it is an order-of-magnitude check,
not a census. What it does mean is:

- another national bulk harvest would mostly add duplicates, closed shops and
  book-adjacent retail, not coverage;
- the valuable work is **verification, contactability and city-level completeness**;
- an association's opt-in member list is worth more than 10,000 more Overture rows,
  because it is curated by people who know which shops are open.

Run the comparison yourself:

```bash
node scripts/fetch-qcew-benchmark.mjs     # key-free, public-domain BLS data
node scripts/coverage-gaps.mjs            # per-state and per-city gap report
```

Outputs: `data/coverage-gaps-report.md`, `data/coverage-gaps.csv`,
`data/coverage-gaps-cities.csv`, and the cached benchmark in
`data/benchmarks/qcew-book-retailers.json`.

## What is already automated

| Source | What it gives | Access | Licence | Status |
| --- | --- | --- | --- | --- |
| OpenStreetMap `shop=books` | Names, addresses, coordinates, some websites, phones, hours, socials | Overpass API, resumable | ODbL 1.0, attribution required | Harvested |
| Overture Maps Places | 16,545 US bookstore records, websites, emails, phones, socials, brand | Public GeoParquet on S3 via DuckDB | CDLA-Permissive 2.0 / Apache-2.0 per record; combined DB stays ODbL | Harvested |
| Shop websites | Public business emails, social profiles, contact pages | Polite crawler, robots.txt honoured, 429/503 backoff | The shop's own public pages | Enriched (550 site-found emails) |
| BLS QCEW | State establishment benchmark | Public CSV API, no key | U.S. government public domain | Cached |
| U.S. Census Geocoder | Coordinates for a permitted address list | Batch endpoint, up to 10,000 addresses | U.S. government public domain | Used by the importer |
| Permitted member lists | Shops OSM/Overture miss, often with current websites | `scripts/import-source.mjs` | Recorded per source | Ready |

## Sources evaluated and what happened

| Source | What it would add | Why it is not a bulk harvest | Decision |
| --- | --- | --- | --- |
| **Wikidata** (CC0) | Notable shops, some websites and socials | Only **196 of 2,415** US "book vendor" items have coordinates; the sample is full of defunct, historic and publisher records | Deferred. Not worth a pipeline; use it to enrich a known shop, never as coverage |
| **Census County Business Patterns** | County establishment counts | The API now redirects to `missing_key.html`; requires a key | Skipped in favour of BLS QCEW |
| **Foursquare OS Places** | An open POI dataset | Its records already feed Overture Places, so incremental coverage is small | No separate harvest |
| **ABA / IndieBound** | ~2,000 member bookstores, curated | Public member directory is a search form, not a bulk feed; membership is opt-in | Partnership conversation only |
| **Regional associations** (CALIBA, PNBA, MIBA, GLIBA, NAIBA, NEIBA, MPIBA, SIBA, SEBA) | Member lists with current shops and websites | Each association owns its list; permission and attribution differ | **Best next source.** Ask for an opt-in export, then import it |
| **Bookshop.org** | ~2,000 affiliated stores | No public catalog API; the locator is not a redistribution feed | Affiliate links and a partnership ask |
| **Libro.fm** | ~2,500 partner stores | No public catalog API; affiliate program runs through Awin | Affiliate links and a partnership ask |
| **Goodreads** | Reader shelves, reviews, book pages | No new API keys since 8 Dec 2020; public RSS retired October 2026; terms prohibit data mining and commercial use | Link-out and user-driven CSV export only |
| **The StoryGraph** | Reader shelves, reviews | No public API; "An API" has been a long-term roadmap item since 2021; terms prohibit commercial ingestion | Link-out and CSV only |
| **Fable** | Reader shelves, clubs | No public API; terms prohibit systematic retrieval and commercial use | Link-out only |
| **Hardcover** | Reading status, progress, lists, catalog | Public GraphQL API (beta) with personal tokens and OAuth; read/write library scopes | **Best sync partner.** Build after the web MVP |
| **Open Library** | Book metadata, ISBNs, covers, public reading logs | CC0 metadata; 1 request/sec default, 3/sec with a User-Agent and contact email; no documented third-party shelf-write flow | Use for metadata and import |
| **Google Books** | Book metadata, previews, shelves | API key; OAuth for private shelves; branding rules | Optional metadata source |
| **BookWyrm** | Federated reading logs | ActivityPub/RSS, no central API; instance-specific rules | Later, if federated readers ask |
| **Google Maps / Yelp** | Places, reviews, hours | Terms prohibit exporting place data | **Do not scrape.** |
| **Bought contact lists** | Emails | No provenance, no permission, CAN-SPAM risk | **Do not use.** |

## Six lawful ways to increase coverage

Ranked by value per unit of effort for this project.

### 1. Ask associations for an opt-in member export (best next move)

The regional associations already maintain the list we want: current members, often with
a website and a contact. The ask is small and concrete:

> "We are building a free indie-bookstore finder. May we have an opt-in export of your
> member directory — name, address, website, and any public contact you allow — with
> attribution and a removal process? We will not scrape the directory, and a member can
> ask us to remove their row at any time."

Start with **CALIBA** (California is the largest gap), **PNBA** (Seattle/Portland are
launch markets), and **MIBA/GLIBA** (strong email states). Use the same email for all,
but name the state data in the first paragraph.

When a list arrives:

```bash
node scripts/import-source.mjs \
  --file=/path/to/caliba-members.csv \
  --name=caliba \
  --label="CALIBA member directory (opt-in export)" \
  --source-url=https://www.caliba.org/members \
  --license="Member export supplied by CALIBA for the Bookloop pilot, 2026-12-04" \
  --geocode

node scripts/directory-sync.mjs --skip-enrich   # rebuild, reseed, verify
```

The importer normalises columns, rejects non-US or coordinate-less rows, geocodes with
the Census batch service when asked, records the licence and source URL, and writes a
review CSV. It never publishes anything.

### 2. Shop submissions and claims (highest freshness)

A shop that corrects its own hours is worth more than any dataset refresh. The claim and
"report a correction" flows belong to the application backend (the backend PR), but the
data path is already here: export submissions as CSV and import them with
`--name=submissions`. Keep the submitter's permission note in `--license`.

Minimum fields: name, street, city, state, postcode, website, public email, hours.
Optional: Instagram, Facebook, events URL, accessibility note.

### 3. Map the gaps in OpenStreetMap (free, but follow the rules)

OSM is missing shops in exactly the thin states the benchmark shows (NC, UT, WV, KY, MD,
SC, PR at the top of the report). If you have ground truth from a shop or an association,
add it to OSM — but as a human editor following OSM's organised-editing and
verification rules, not as an automated import. Then re-run:

```bash
node scripts/fetch-bookstores.mjs --states --only=NC,UT,WV,KY
node scripts/directory-sync.mjs --skip-enrich
```

Do not copy a proprietary directory into OSM. Do not create placeholder shops.

### 4. Review the edges of Overture (quality, not quantity)

The Overture harvest uses a 0.6 confidence floor. Lowering it adds records but also adds
noise. If you use it to find misses in a thin state, run it into a separate directory and
review before merging:

```bash
python3 scripts/fetch-overture.py --min-confidence=0.45 --out=/tmp/overture-review
```

The right question is "is this a real, open, independent bookshop?" — not "does it raise
the count?".

### 5. Partner exports (Bookshop.org, Libro.fm, ABA)

These are affiliate/partner relationships, not scrape targets. A partner export with
permission uses the same importer. Until there is a signed agreement, use the public
affiliate link programs for revenue and link-outs, and do not copy the store locator.

### 6. Events, libraries and festivals (engagement, not rows)

Libraries, literary festivals, BIDs and main-street groups publish events and often have
a newsletter. They will not give you a bookstore list, but they will co-promote a city
guide, which is how a directory becomes useful. Event feeds should come from a feed or an
API, or from the venue's own submission — not from scraping event pages without
permission.

## Scraper decision checklist

Before writing a new collector, answer these in the source's row in this document:

1. **Is there an official API, feed or download?** Use it first.
2. **What do the terms say?** Read the ToS, robots.txt and licence. "Publicly visible" is
   not the same as "may be collected and redistributed".
3. **Is the data factual or creative?** Names, addresses and coordinates are facts;
   reviews, descriptions and photos carry copyright and database rights.
4. **Can the source be attributed and removed?** If not, do not publish it.
5. **Does it need authentication or bypassing a limit?** Then it is not a source.
6. **Does it contain personal data?** Do not collect reviewer names, emails or profiles. The
   Reddit collector deliberately drops author fields.
7. **What is the refresh cadence?** Weekly for OSM, monthly/quarterly for Overture,
   monthly for enrichment, and only on permission for member lists.
8. **Who reviews the licence?** A human, before the first production publish.

## What to do with the 19,151 rows now

In priority order:

0. **Start with `data/coverage-workqueue.csv`.** It lists 500 independent shops without a
   site-found email, balanced by action: crawlable websites first, then dataset addresses
   to verify, then social/phone only, then no channel at all. The full counts are in
   `data/coverage-gaps-report.md` (3,572 crawlable, 8,564 to verify, 140 social/phone only,
   2,289 with no channel). Rows carry review flags for comics, campus stores,
   Friends-of-the-Library and missing city; a flag is a hint, not a verdict.
1. **Verify the 9,820 Overture and 476 OSM emails.** MX check first, then a site check. Record
   `emailSource` when confirmed. Do not email the raw dataset.
2. **Work the 2,770 unreachable rows.** No website, phone, email or social usually means
   closed, misclassified, or a real gap worth a phone call.
3. **Review same-name groups in one city.** The coverage report counts them per state.
   Real branches stay; duplicates merge.
4. **Ship one city guide (Seattle).** It has 119 listings, 28 site-found emails and only
   5 indie shops without a contact channel — the best ratio in the launch set.
5. **Then ask associations.** The data gives the ask credibility: "we already list 560
   Washington shops; we are missing 62 with no contact channel." Use the short association
   and partner-shop notes in `docs/permission-request.md`.
6. **Re-run the benchmark quarterly.** It is one command and it keeps the team honest.

## Maintenance

| Cadence | Job |
| --- | --- |
| Weekly | OSM refresh; `directory-sync`; verify |
| Monthly | Deep contact pass; review new reports and closures |
| Quarterly | Overture release update; BLS benchmark refresh; coverage report |
| On permission | Association/shop submissions through `import-source` |
| Every publish | ODbL attribution, Overture notices, source licences visible |
