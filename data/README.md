# Data sources

## National bookstore directory (`data/osm-us/`, generated)

A source-specific pipeline that builds a US bookstore directory for partnership outreach.
It is separate from the three-city storefront seed, which the application pull request owns.

```bash
node scripts/fetch-bookstores.mjs               # one US-wide Overpass query; resumable
node scripts/fetch-bookstores.mjs --states      # one query per state/territory (authoritative, slower)
node scripts/fetch-bookstores.mjs --states --only=NY,CA
node scripts/build-directory.mjs                # normalise + dedupe + report
node scripts/directory-sync.mjs                 # one command: rebuild, enrich, reseed, verify
node scripts/directory-sync.mjs --skip-enrich    # rebuild and reseed without crawling
node scripts/enrich-contacts.mjs --limit=50      # one enrichment pass only (resumable)
node scripts/outreach-batch.mjs --limit=25       # next batch, appended to the suppression log
```

Flags accept both `--name=value` and `--name value`; a flag that needs a value is rejected
rather than silently ignored.

- `scripts/fetch-bookstores.mjs` queries Overpass for the whole US and writes
  `data/osm-us/US-ALL.json`, or with `--states` once per state or territory area into
  `US-XX.json`. It sends
  one request at a time, waits between requests, retries with backoff and skips work already on
  disk, so re-running the same command fills gaps.
- `data/us-states.geojson` holds the 50 states, DC and the five territories from the US Census
  TIGERweb state boundaries (public domain, simplified for point-in-polygon checks), used only
  to infer a state for shops whose OSM address omits it. `addr:state` always wins when present.
- `scripts/build-directory.mjs` reads the harvest, normalises names, addresses and contact
  fields, merges same-name listings within 150 m, flags chains (`brand` tag or name list) and
  writes `us-bookstores.json`, `.csv`, `.sql` and `us-bookstores-report.md`. The SQL starts by
  deleting the table's rows, so reloading it replaces the directory instead of duplicating it.
  Each record also carries `enriched_at` and `email_source`, exported to the CSV and database,
  so a contact's freshness and origin survive outside the JSON.
- `scripts/enrich-contacts.mjs` reads each shop's own website for public business contact
  details: `robots.txt` and `Crawl-delay` are honoured on every redirect hop, contact links are
  resolved against the page it actually landed on (so an apex/www redirect does not hide the
  contact page), 429/503 are retried with backoff, three pages per shop are read by default (up
  to four with `--pages`), reading stops after 600 KB of a response, and requests are spaced per
  host.
  Output includes `us-bookstores-outreach.csv`, and progress is stored as `enrichedAt` so it
  resumes where it stopped. `--retry-errors` re-opens only transient failures (network,
  timeout, 429 and 5xx); a 403 or 404 stays checked unless `--force` is used.
- `scripts/directory-sync.mjs` is the single command: build, enrich, rebuild, reseed and then
  hash every exported column of every row in JSON, CSV, SQL and the database and check the
  report's summary and its full per-state table, exiting non-zero if any detail differs. Tests:
  `node --test test/`. It refuses to build a national directory from fewer than 51 state files
  without `US-ALL.json`, and refuses to replace a directory with a harvest that is more than 10%
  smaller, unless `--allow-shrink` is passed, so one leftover state file cannot wipe the rest. `--verify-only` re-checks without crawling; `--remote` seeds the remote
  database (needs the application backend's Wrangler config); `--db=<path>` chooses a specific
  SQLite file. Without a Wrangler config it uses the one local D1 that already holds
  `bookstore_directory`, or creates `data/directory.sqlite`, so the command works on a checkout
  that does not have the application backend yet.
- `scripts/outreach-batch.mjs` picks indie shops that have an email, writes
  `data/outreach-batch.csv` and appends them to `data/outreach-log.csv`, which acts as the
  suppression list: an id or email is suppressed while any of its rows has a status other
  than `released`. Batching therefore reserves those shops (status `queued`); if you discard a
  batch without sending it, set those rows to `released` (or delete them). Update the status
  column as replies, bounces and unsubscribes come in. The log is durable state, not a
  rebuildable artefact: back it up and never delete it while shops are still contacted.

This is OSM's coverage, not a census of every US bookshop: stores missing from OSM, association
members that are not mapped, and shops not tagged `shop=books` are absent. The ABA member
directory and Overture Maps Places are the next free sources for gap-filling.

The data lands in the `bookstore_directory` table (`migrations/0005_bookstore_directory.sql`).
`directory-sync` seeds it through Wrangler when this checkout has the application backend's
config, and otherwise applies the migration and SQL to the local D1 file directly (or to
`data/directory.sqlite` when no local D1 exists yet).

**Licensing and sources.** OSM data is ODbL 1.0: attribution is required everywhere it is shown,
and a published derivative database must also be ODbL. Overture Maps Places is CDLA Permissive
2.0 and carries `websites`, `phones`, `emails` and `socials`; it can fill coverage gaps, but
joining it to OSM data can still make the combined database an ODbL derivative. Do not scrape
Google Maps or Yelp — their terms prohibit exporting place data — and do not email shops from a
list you did not build or verify.

**Outreach.** US commercial email must follow CAN-SPAM: accurate headers, a real postal address,
clear identification as an advertisement unless the recipient gave prior affirmative consent,
and a working opt-out honoured within 10 business days. The statutory maximum is $53,088 per
email and is adjusted annually. Use only contact details a business publishes for enquiries and
avoid bought lists. Send from a domain you own with SPF, DKIM and DMARC set up, start with
batches of 20–30, and never import the CSV into a shared mailing list.
