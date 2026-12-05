# Permitted supplemental sources

This directory holds lists the project has explicit permission to use: a regional
bookseller association's opt-in member export, a partner's shop list, or shop submissions.
It is **not** a place for a scrape of Google Maps, Yelp, Bookshop.org, Libro.fm, Goodreads
or any other directory whose terms prohibit redistribution.

Each `<source>.json` file is written by `scripts/import-source.mjs` and contains:

- `source` — the slug used in the directory (`caliba`, `pnba`, `submissions`);
- `label`, `sourceUrl`, `license`, `checkedAt`, `importedAt`;
- `records` — normalised rows with an id prefixed by the source slug, coordinates, and
  `emailSource: "source:<slug>"` when the list supplied an email.

The build refuses a file without a licence note. That is intentional: an unattributable
row is worse than a missing row. Use the association and partner-shop notes in
`docs/permission-request.md` to ask for a list; do not send a mass request.

```bash
node scripts/import-source.mjs \
  --file=/path/to/members.csv \
  --name=caliba \
  --label="CALIBA member directory (opt-in export)" \
  --source-url=https://www.caliba.org/members \
  --license="Member export supplied by CALIBA for the Bookloop pilot, 2026-12-04" \
  --geocode

node scripts/directory-sync.mjs --skip-enrich
node scripts/coverage-gaps.mjs
```

`<source>-review.csv` is a per-row audit trail (imported, skipped, rejected, geocoded). It
is gitignored because it can contain raw input. The `<source>.json` is the reviewed input,
but it is also gitignored by default because it can contain partner emails. Before force-adding
one, confirm that the licence permits redistribution and that every contact is meant to be
public; otherwise keep it local and let the build read it from disk.

Before publishing, confirm that the source's terms allow combining its rows with
OpenStreetMap data. A combined published database may need to be ODbL; the source's own
attribution and removal process still apply.
