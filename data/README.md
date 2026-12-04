# Data sources

## National bookstore directory (`data/osm-us/`, generated)

A source-specific pipeline that builds a US bookstore directory for partnership outreach.
It is separate from the three-city storefront seed, which the application pull request owns.

```bash
node scripts/fetch-bookstores.mjs               # one US-wide Overpass query; resumable
node scripts/fetch-bookstores.mjs --states      # one query per state/territory (authoritative, slower)
python3 scripts/fetch-overture.py               # Overture Places bookstores, one file per state
python3 scripts/fetch-overture.py --count       # count Overture candidates without writing
python3 scripts/fetch-overture.py --export-lite=/tmp/overture-city.parquet  # write a lean export
python3 scripts/fetch-overture.py --from-parquet=/tmp/overture-city.parquet  # import that export
node scripts/fetch-bookstores.mjs --states --only=NY,CA
node scripts/build-directory.mjs                # normalise + dedupe + report
node scripts/directory-sync.mjs                 # one command: rebuild, enrich, reseed, verify
node scripts/directory-sync.mjs --skip-enrich    # rebuild and reseed without crawling
node scripts/enrich-contacts.mjs --limit=50      # one enrichment pass only (resumable)
node scripts/enrich-contacts.mjs --deep          # second pass: sitemaps + contact paths, no email only
node scripts/enrich-contacts.mjs --save-only     # rewrite the outreach CSV without crawling
node scripts/outreach-batch.mjs --limit=25       # next batch, appended to the suppression log
node scripts/export-launch-markets.mjs          # reviewable Seattle/NYC/Chicago slice
node scripts/fetch-qcew-benchmark.mjs            # cache the BLS QCEW state benchmark
node scripts/coverage-gaps.mjs                   # state/city contactability and gap report
node scripts/import-source.mjs ...               # a permitted member list (+ Census geocoding)
node scripts/feedback-report.mjs                 # themes/requests from a feedback export
node scripts/feedback-reddit.mjs --dry-run       # official Reddit API request preview
```

Flags accept both `--name=value` and `--name value`; a flag that needs a value is rejected
rather than silently ignored.

- `scripts/fetch-bookstores.mjs` queries Overpass for the whole US and writes
  `data/osm-us/US-ALL.json`, or with `--states` once per state or territory area into
  `US-XX.json`. It sends
  one request at a time, waits between requests, retries with backoff and skips work already on
  disk, so re-running the same command fills gaps.
- `scripts/fetch-overture.py` reads Overture Maps Places (pinned release, DuckDB over the
  public S3 GeoParquet) and writes one `data/overture-us/US-XX.json` per state. It keeps
  records whose taxonomy contains `bookstore`, drops `permanently_closed` places and anything
  below the confidence floor (default 0.6), assigns a state from the address region or a
  point-in-polygon fallback; `--export-lite` also carries city and postcode. Overture has no per-place
  public page, so `source_url` points at the dataset browser and the GERS id stays in `id`.
  Needs `duckdb` with the httpfs/spatial extensions: `python3 -m pip install duckdb`.
  A full-row national scan is slow. `--export-lite` writes a reproducible lean, bbox-first
  Parquet export (`id, name, websites, emails, city, postcode, brand, lon, lat`), and
  `--from-parquet` imports it in seconds. Lean rows have no street address, phone or social
  profile; the city and postcode come from Overture's address and can be absent. Those rows are
  marked `source: overture` and `emailSource: overture`; they are not site-verified.
- `data/us-states.geojson` holds the 50 states, DC and the five territories from the US Census
  TIGERweb state boundaries (public domain, simplified for point-in-polygon checks), used only
  to infer a state for shops whose OSM address omits it. `addr:state` always wins when present.
- `scripts/build-directory.mjs` reads both harvests, normalises names, addresses and contact
  fields, merges same-name listings within 150 m, flags chains (`brand` tag or name list) and
  writes `us-bookstores.json`, `.csv`, `.sql` and `us-bookstores-report.md`. The SQL starts by
  deleting the table's rows, so reloading it replaces the directory instead of duplicating it.
  Each record also carries `enriched_at` and `email_source`, exported to the CSV and database,
  so a contact's freshness and origin survive outside the JSON. A record present in both
  sources keeps `source` as `osm+overture` and prefers the OSM source URL.
- `scripts/enrich-contacts.mjs` reads each shop's own website for public business contact
  details: `robots.txt` and `Crawl-delay` are honoured on every redirect hop, contact links are
  resolved against the page it actually landed on (so an apex/www redirect does not hide the
  contact page), 429/503 are retried with backoff, three pages per shop are read by default (up
  to four with `--pages`), reading stops after 600 KB of a response, and requests are spaced per
  host.
  Output includes `us-bookstores-outreach.csv`, and progress is stored as `enrichedAt` so it
  resumes where it stopped. `--retry-errors` re-opens only transient failures (network,
  timeout, 429 and 5xx); a 403 or 404 stays checked unless `--force` is used. `--deep` re-reads
  every shop that still has no email (except permanent 401/403/404/410/451/456 and robots
  blocks), follows `/sitemap.xml` and probes conventional contact paths, and decodes Cloudflare
  email obfuscation and bracketed `name [at] domain [dot] tld` addresses.
- `scripts/directory-sync.mjs` is the single command: build, enrich, rebuild, reseed and then
  hash every exported column of every row in JSON, CSV, SQL and the database and check the
  report's summary and its full per-state table, exiting non-zero if any detail differs. Tests:
  `node --test`. It refuses to build a national directory from fewer than 51 state files
  without `US-ALL.json`, and refuses to replace a directory with a harvest that is more than 10%
  smaller, unless `--allow-shrink` is passed, so one leftover state file cannot wipe the rest. `--verify-only` re-checks without crawling; `--remote` seeds the remote
  database (needs the application backend's Wrangler config); `--db=<path>` chooses a specific
  SQLite file. Without a Wrangler config it uses the one local D1 that already holds
  `bookstore_directory`, or creates `data/directory.sqlite`, so the command works on a checkout
  that does not have the application backend yet.
- `scripts/export-launch-markets.mjs` writes `data/launch-market-shops.csv`, a small
  reviewable slice for Seattle, the five New York City boroughs and Chicago. The full row
  files stay gitignored; this fixture and `data/us-bookstores-report.md` are committed.
- `scripts/outreach-batch.mjs` picks indie shops that have an email, writes
  `data/outreach-batch.csv` and appends them to `data/outreach-log.csv`, which acts as the
  suppression list: an id or email is suppressed while any of its rows has a status other
  than `released`. Batching therefore reserves those shops (status `queued`); if you discard a
  batch without sending it, set those rows to `released` (or delete them). Update the status
  column as replies, bounces and unsubscribes come in. The log is durable state, not a
  rebuildable artefact: back it up and never delete it while shops are still contacted.

- `scripts/fetch-qcew-benchmark.mjs` caches the U.S. Bureau of Labor Statistics QCEW
  count of private book-retailer and news-dealer establishments (NAICS 459210) by state.
  It is public-domain data and needs no key. The benchmark is a sanity check, not a target:
  QCEW excludes non-employers and public/university stores and includes news dealers.
- `scripts/coverage-gaps.mjs` turns the directory and that benchmark into a work queue:
  per-state and per-city contactability, unverified dataset emails, missing cities, stale
  enrichment and same-name groups that need a duplicate review. It writes
  `data/coverage-gaps-report.md`, two aggregate CSVs and `data/coverage-workqueue.csv` —
  500 independent shops balanced across crawlable sites, dataset emails to verify,
  social/phone-only rows and no-channel rows. **This is the report to read before adding
  another source.**
- `scripts/import-source.mjs` imports a list the project is permitted to use — an
  association's opt-in member export, a partner list, or shop submissions — recording the
  source URL and licence, rejecting non-US or coordinate-less rows, and optionally geocoding
  addresses with the Census batch service. It writes `data/extra-sources/<name>.json` and a
  per-row review CSV. `build-directory` refuses a supplemental file with no licence note.
- `scripts/feedback-report.mjs` and `scripts/feedback-reddit.mjs` turn support mail, survey
  replies, store reviews or public Reddit posts into a themes and feature-request report.
  See `docs/feedback.md`. Raw feedback stays in `data/feedback/`, which is gitignored.

This is the combined coverage of OSM and Overture Maps Places, not a census of every US
bookshop: stores missing from both, association members that are not mapped, and shops neither
dataset categorizes as a bookstore are absent. The directory has **19,151 listings against a
BLS benchmark of 7,843 private employer establishments (2.44×)**, so the constraint is
precision and verified contactability, not row count. The ABA member directory and the
regional associations are the next opt-in sources; they have no bulk feed, so they need a
partnership conversation rather than a scrape.

The data lands in the `bookstore_directory` table (`migrations/0005_bookstore_directory.sql`).
`directory-sync` seeds it through Wrangler when this checkout has the application backend's
config, and otherwise applies the migration and SQL to the local D1 file directly (or to
`data/directory.sqlite` when no local D1 exists yet).

**Licensing and sources.** OSM data is ODbL 1.0: attribution is required everywhere it is shown,
and a published derivative database must also be ODbL. Overture Maps Places is
CDLA-Permissive-2.0 for Meta/Microsoft records and Apache-2.0 for Foursquare records (per-record
`sources[].license`); it carries `websites`, `phones`, `emails` and `socials`, but joining it to
OSM data still makes the combined database an ODbL derivative. Do not scrape Google Maps or
Yelp — their terms prohibit exporting place data — and do not email shops from a list you did
not build or verify.

**Outreach.** US commercial email must follow CAN-SPAM: accurate headers, a real postal address,
clear identification as an advertisement unless the recipient gave prior affirmative consent,
and a working opt-out honoured within 10 business days. The statutory maximum is $53,088 per
email and is adjusted annually. Use only contact details a business publishes for enquiries and
avoid bought lists. Send from a domain you own with SPF, DKIM and DMARC set up, start with
batches of 20–30, and never import the CSV into a shared mailing list.
