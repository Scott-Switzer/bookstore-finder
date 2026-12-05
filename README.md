# bookloop

A playful, small static bookstore finder for the pilot cities Singapore, New York City, and Chicago.

## Run locally

Serve this folder with any static file server (for example, `python -m http.server 8000`) and open the local address in a browser. Serving over HTTP avoids cross-origin restrictions that can affect `file://` pages. The prototype loads Leaflet and map tiles over the internet.

The prototype is installable: `manifest.webmanifest`, `icons/` and `sw.js` provide a PWA shell (the service worker needs HTTP, not `file://`). The listings are still fictional sample data.

## Prototype data

The bookstore finder and `events.html` use fictional sample records from `prototype-data.js` and `events.js`. These are deliberately labeled as samples in the UI and exist only to make the vibe filters, map pins, city selector, event cards, and date filters testable. They are not real bookstore or event recommendations.

Vibe categories use OR matching among selected tags within a category, and AND matching between categories. For example, selecting “Used books” and “Sci-fi & fantasy” in Selection matches either tag; adding “Cozy” in Atmosphere then requires the bookstore to also have that atmosphere tag. Search text is applied together with the vibe filters.

## Current data sourcing status

The UI prototype does not scrape directories or fetch live bookstore/event data. For a real launch, replace the example records with verified bookstore and event information from permitted directories, APIs, or owner-submitted sources. Review each source's terms and attribution requirements, retain source links and verification dates, and don't imply independent status or details such as accessibility have been confirmed unless they have.

## Next steps

### 1. Replace sample shops with a verified indie bookstore directory

The map currently uses fictional sample listings so the prototype can demonstrate vibe filtering without presenting unverified locations as real. Replace those examples with independent-bookstore directory data. OpenStreetMap may later be used as an optional location source, but it does not distinguish independent stores from chains consistently.

- Identify reputable directories and sources for Singapore, New York City, and Chicago. Track each source's owner, URL, coverage, last-checked date, terms of use, attribution requirements, and whether automated collection is permitted.
- Review terms of service, robots.txt, copyright, and applicable privacy rules before scraping. Prefer an official API, downloadable dataset, or permission from the directory when available. Do not bypass access controls or rate limits.
- Implement a separate, source-specific import for each permitted source. Normalize records into a common bookstore format, and retain source attribution and the source record URL so entries can be checked later.
- Deduplicate against OSM and other directories using stable IDs where available, then compare normalized names, addresses, and coordinates. Flag uncertain matches for manual review rather than merging them automatically.
- Treat directory membership as evidence of indie status, not an unconditional guarantee. Record the source and date used to verify a store, and provide a way to report a closure or incorrect listing.
- Keep OSM as an optional location source or fallback, while clearly distinguishing OSM-only results from directory-verified independent bookstores.
- For a production deployment, run imports on a schedule on a backend, cache results, log source failures, and review changes before publishing. Avoid making a visitor's browser scrape directory websites directly.

### 2. Connect vibe categories to verified bookstore tags

The interactive category tabs and multi-select chips are implemented as a prototype. Connect them to a small, consistent vocabulary of reviewed bookstore tags. A first version could include:

- **Selection:** used books, sci-fi & fantasy, romance, art & design, children's books, local authors, zines & small press.
- **Atmosphere:** cozy, quiet, bright, spacious, browse-for-hours.
- **Experience:** staff picks, author events, book clubs, readings, café.
- **Practical:** budget-friendly, accessible entrance, open late.

Keep the first release focused on a manageable set of tags; categories can be adjusted based on what readers actually use. Define clear guidance for subjective tags such as “cozy” and use factual descriptions only when they have been checked.

- Display the categories as tabs in the bookstore explorer, with selectable tag chips within each tab. Make active selections obvious, allow multiple selections, and include a clear-filters action.
- Use a predictable filter rule: selected tags within one category match any of those tags; when tags are selected in multiple categories, a bookstore must match at least one selection in each selected category.
- Show the result count as filters change, and provide a helpful empty state when no bookstores match.
- Keep curated tags separate from OSM records. Associate them with a stable bookstore ID and store their source, status (for example, editor-reviewed, store-confirmed, or community-suggested), and last-updated date.
- Start with editor-curated tags for the pilot. If readers or stores can suggest tags later, queue those suggestions for review instead of publishing them immediately.
- Label tags by provenance so users can tell whether a detail was verified by a bookstore, reviewed by the project, or suggested by the community.

### 3. Replace sample events with verified upcoming events

The separate `events.html` page already demonstrates city and date filtering with fictional sample events. Replace them with verified upcoming events for Singapore, New York City, and Chicago, including links to the original event listing.

- Include the event title, bookstore, city, start date and time, timezone, event page URL, and the date the listing was last checked. Add an end time, cost, or registration link when the source provides it.
- Collect event information only from sources that permit reuse or provide an API/feed. Check source terms and attribution requirements; link visitors to the source rather than copying unnecessary description text.
- Store event records separately from bookstore records and associate each with a bookstore ID where possible. Retain the source URL and source name for verification.
- Expire or archive past events automatically. Recheck upcoming listings regularly and provide a way to report cancelled, changed, or missing events.
- Show clear loading, empty, and unavailable states for each city so a data-source outage does not look like there are no events.
- Begin with a small, manually reviewed set of event sources for each city. Automate collection only after permissions and a reliable update process are established.

### Suggested implementation order

1. Select and document permitted directory and event sources for all three cities.
2. Create normalized bookstore and event data formats, including stable IDs and source attribution.
3. Import and manually verify a small pilot dataset; keep OSM as a clearly labeled fallback.
4. Connect the existing vibe-category tabs and filters to curated tags.
5. Connect the events page to verified city-specific events, then automate refresh and expiry once the source workflow is reliable.
6. If the project grows beyond a static prototype, move imports and scheduled refreshes to a small backend with caching, monitoring, and an editorial review process.

## National bookstore directory

A separate, source-specific pipeline builds a US-wide bookstore directory for partnership outreach. It is documented in `data/README.md`:

```bash
node scripts/fetch-bookstores.mjs          # harvest shop=books from OpenStreetMap
python3 scripts/fetch-overture.py           # harvest bookstores from Overture Maps Places
python3 scripts/fetch-overture.py --export-lite=/tmp/overture-city.parquet  # write a lean export
python3 scripts/fetch-overture.py --from-parquet=/tmp/overture-city.parquet  # import that export
node scripts/enrich-contacts.mjs --deep     # second contact pass: sitemaps + contact paths
node scripts/directory-sync.mjs             # one command: rebuild, enrich, reseed, verify
node scripts/outreach-batch.mjs             # next outreach batch, with a suppression log
node scripts/export-launch-markets.mjs      # Seattle/NYC/Chicago reviewable slice
node scripts/fetch-qcew-benchmark.mjs       # cache the official BLS coverage benchmark
node scripts/coverage-gaps.mjs              # per-state and per-city work queue
node scripts/import-source.mjs ...          # a permitted member list, with Census geocoding
node scripts/feedback-report.mjs            # themes and feature requests from feedback
node scripts/feedback-reddit.mjs --dry-run  # official Reddit API request preview
```

`directory-sync` hashes every exported field of every row in JSON, CSV, SQL and the database, checks the report's summary and its full per-state table, and exits non-zero if anything differs. It refuses to replace a much larger directory with a partial harvest unless `--allow-shrink` is passed. Run the tests with `node --test`. Without the application backend's Wrangler config it seeds and verifies a stand-alone `data/directory.sqlite`, created on demand. OSM is ODbL 1.0 (attribution is required, and a published derived database stays ODbL); Overture Maps Places is CDLA-Permissive 2.0 for Meta/Microsoft records and Apache-2.0 for Foursquare records, but a combined database must still stay ODbL. This is the two datasets' coverage, not a census of every US bookstore. The rows land in `bookstore_directory` (`migrations/0005_bookstore_directory.sql`), which is loaded through `directory-sync` once the application backend and its D1 binding are checked out.

## Coverage, feedback and growth

The directory holds 19,151 listings, which is **2.44× the 7,843 private book-retailer and
news-dealer establishments** that BLS QCEW counts for 2025 Q2. That is a precision warning,
not a coverage win: the next data work is verifying the 10,296 unverified dataset emails
(9,820 Overture, 476 OSM), contacting the 2,770 shops with no contact channel, and reviewing
duplicates — not another bulk harvest.
`data/coverage-gaps-report.md` is the generated work queue, and
`data/coverage-workqueue.csv` lists the first 500 shops to verify.

- [`docs/data-sources.md`](docs/data-sources.md) — what to harvest, what to ask associations
  for, what not to scrape, and the lawful coverage ladder.
- [`docs/growth-playbook.md`](docs/growth-playbook.md) — communities and their rules, book-app
  integrations, social profiles, free marketing and a 90-day launch sequence.
- [`docs/mobile-app.md`](docs/mobile-app.md) — PWA first, then Expo; the read API, deep links,
  offline behavior and App Store/Play requirements.
- [`docs/feedback.md`](docs/feedback.md) — how to collect feedback, read it without fooling
  yourself, and turn themes into a roadmap.
