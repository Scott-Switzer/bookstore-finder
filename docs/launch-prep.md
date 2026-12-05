# Launch preparation: coverage, consumer value and partnerships

Research memo, December 2026. This is preparation only: nothing is launched, no store has been
contacted, and no outreach email has been sent. The outreach log remains queued suppression
state, not a send history.

## Where the directory stands

| Measure | Count |
| --- | ---: |
| Bookshops | 19,151 |
| Independent | 15,035 |
| Chain | 4,116 |
| Sourced from OpenStreetMap | 5,384 |
| Sourced from Overture Maps Places | 16,545 |
| Listed in both | 2,778 |
| Overture-only (not matched to OSM) | 13,767 |
| With a city | 17,709 (92%) |
| With a website | 15,109 |
| With a phone (OSM or site-enriched) | 1,938 |
| With an email | 10,846 (9,034 independent) |
| Email found on the shop's own site | 550 |
| Email supplied by Overture (unverified) | 9,820 |
| Email from OSM tags | 476 |
| With a social profile (OSM or site-enriched) | 958 |
| Reachable by any channel | 16,381 |
| No email, website, phone or social | 2,770 |
| Eligible for outreach (indie + email, after suppression) | 9,005 |

### The benchmark that reframes coverage

BLS QCEW counts **7,843 private book-retailer and news-dealer establishments** in the US
(2025 Q2, NAICS 459210). The directory has 19,151 listings — **2.44× the benchmark**. QCEW
excludes non-employers and public/university stores and includes news dealers, so it is not
a census; it is a warning that another bulk harvest would mostly add duplicates, closures and
book-adjacent retail, not coverage. The next data win is verifying the 10,296 unverified
dataset emails (9,820 Overture, 476 OSM), contacting the 2,770 shops with no channel, and
reviewing same-name groups. Run
`node scripts/coverage-gaps.mjs`; the generated `data/coverage-gaps-report.md` is the work
queue, and `docs/data-sources.md` records which sources are worth adding.

The gap is not evenly spread. Large states with solid email coverage already have enough shops
for a credible city guide; the weakest combine small absolute counts with low email coverage.
The highest percentage coverage is in smaller states (Vermont 76%, Alaska 68%, Iowa 66%), where
one dataset match moves the rate; the large-state list below is the useful planning set.

- **Large states with the strongest email coverage:** Michigan 60% (392 of 651), Pennsylvania 58% (488 of 836), Illinois 58% (402 of 689), New York 57% (745 of 1,304), Ohio 56% (370 of 660), Texas 55% (681 of 1,244)
- **Largest coverage gaps:** Hawaii 41% (29 of 71), Washington DC 44% (31 of 71), Arizona 48% (154 of 320); by absolute count, California has 1,042 shops without an email, Texas 563, New York 559, Florida 471 and Pennsylvania 348

This is enough to begin shop and association conversations. It is not enough to call the
directory a national census, and it is not yet enough to email at scale: only 550 emails were
found on the shop's own site, while 9,820 came from Overture and 476 from OSM tags. Treat the
9,005 eligible rows (9,034 total) as a verification queue, not a send list.

**First three launch markets, chosen from the data:**

| Market | Shops | Independent | Email | Site-found |
| --- | ---: | ---: | ---: | ---: |
| Seattle, WA | 119 | 101 | 81 | 28 |
| New York City (five-borough aggregate) | 425 | 356 | 247 | 24 |
| Chicago, IL | 187 | 150 | 110 | 14 |

Seattle, New York City and Chicago each already have at least 10 site-found emails, so they can
carry a first city guide without pretending the rest of the country is ready. The New York row
aggregates Manhattan, Brooklyn, the Bronx, Queens and Staten Island. Portland, OR (122 shops,
10 site-found) is the next alternate. City-level coverage is 17,709 of 19,151 shops (92%); the
1,442 without a city are a state-level tail. The reviewable slice is
`data/launch-market-shops.csv` (731 shops), regenerated with
`node scripts/export-launch-markets.mjs`.

## What readers need

Ranked by impact on a first visit and the effort needed to ship it.

1. **Trust that a listing is real and current.** Show the last-checked date, the source, and a
   working "report a correction or closure" path. A directory that admits uncertainty is more
   useful than one that presents stale data confidently. Data already supports this: `checked_at`,
   `enriched_at`, `source` and `source_url` are exported.
2. **Fast local discovery.** Map, city/ZIP search, "independent only", and "open now" from
   `opening_hours`. This is the core job: find a bookshop near me that is open. Hours exist for
   2,204 shops; do not hide the rest, just mark unknown.
3. **A reason to come back.** Shop-submitted events, staff picks and book-club schedules. This is
   also the partnership hook: a listing is passive, an event is a reason to visit. Build the
   submission flow before the calendar.
4. **A reason to choose the indie.** A short "why this shop" line, a link to the shop's own site,
   and where available its Bookshop.org or Libro.fm link. Do not imply that every shop has joined
   those programs.
5. **Trip planning.** Cluster shops by neighborhood, show hours and accessibility, and let a
   reader save a short list. This uses coordinates and hours already in the data.
6. **Contribution.** "Suggest a shop", "claim this listing" and "report a problem" give readers
   and owners a way to improve the map without an editorial team manually chasing every row.

### What not to build yet

- Inventory or "is this book in stock" search: it needs POS integrations no independent can
  support at launch.
- Reviews, ratings, or a social feed: moderation cost without a data advantage.
- AI recommendations: not useful before there is enough event, staff-pick and visit data.
- Gamification and badges: engagement theatre before the core map is trustworthy.

## What shops need

The offer should be small enough that a bookseller can say yes in one conversation:

> "Your shop is already on the map. Claim the listing for free to correct the details and add
> events. We link to your website and, if you use them, your Bookshop.org or Libro.fm page. No
> fee, no exclusivity, no inventory work."

What we ask of a shop:

1. Claim the listing and confirm the address, hours and contact details.
2. Add one upcoming event, or tell us where the shop already publishes events.
3. Put a small "find us on Bookloop" QR card by the register and share the listing once.

What we give the shop:

- A corrected, permanent listing with a source link.
- An event submission path and a shareable event page.
- A one-page onboarding card and QR poster.
- A monthly "what readers near you searched for" note, once there is enough traffic to make it
  honest.

## Partnership ladder

| Tier | Targets | Ask | Why it matters | Effort |
| --- | --- | --- | --- | --- |
| 1. Individual shops | 25–50 in the strongest states | Claim, one event, one share | Proves the claim/event loop and produces testimonials | Low |
| 2. Regional associations | CALIBA, PNBA, MIBA, GLIBA, NAIBA, NEIBA, MPIBA, SIBA, SEBA | Member benefit: free claim + co-branded map; opt-in member list | Associations already own trust and member directories | Medium |
| 3. ABA / IndieBound | ABA membership and IndieCommerce teams | A pilot member benefit; no bulk scrape | IndieBound lists only ABA members; a partnership is the lawful route | Medium |
| 4. Bookshop.org | Bookshop.org affiliate team | Per-shop affiliate links where the shop already has one; media affiliate as fallback | Stores earn 30% on their Bookshop.org links; the app can send readers there | Low |
| 5. Libro.fm | Libro.fm bookstore partnerships | Per-shop audiobook links or a general affiliate link | Adds an audiobook path without inventory work | Low |
| 6. Publishers | PRH, HarperCollins, Macmillan, Simon & Schuster, Hachette; indie publisher coalitions | Sponsor a staff-picks or regional reading list; provide ARCs or author events | Content and events that shops want, with a funder | Medium |
| 7. Libraries, festivals, main-street groups | City library systems, literary festivals, BIDs | Cross-promote city guides and events | Local distribution without paid ads | Medium |

### Partnership notes

- **ABA/IndieBound:** the public member directory is a search form, not a bulk feed; IndieBound
  lists ABA members that opt in. The right ask is a member benefit or a pilot, not a scrape.
- **Bookshop.org:** bookstore affiliates must be ABA members with a physical location and earn
  30% on their own links; non-bookstore affiliates earn 10%. Display a shop's existing link only
  if the shop confirms it.
- **Libro.fm:** bookstore partners get no-cost setup and a dashboard; affiliates earn 10% on
  audiobooks and 30% on new memberships. Treat it as an optional per-shop link, not a default.
- **Regional associations:** most publish a member directory and sell conference or newsletter
  access. A co-branded "find a member store" map is a warmer ask than a sponsorship.
- **Do not** scrape Google Maps, Yelp, or a bought list. Their terms prohibit exporting place
  data, and a list we did not build or verify is not safe to email.

## Launch readiness checklist

### Legal and trust

- [ ] ODbL attribution and Overture licence notices on the data page.
- [ ] Privacy policy, terms, and a working takedown/correction contact.
- [ ] Claim and report flows that do not require an account to submit.
- [ ] Email compliance deferred: if anyone sends, they need CAN-SPAM headers, a postal address,
      an opt-out honoured within 10 business days, SPF/DKIM/DMARC, and a suppression process.
- [ ] No claim of "verified" unless a human or the shop confirmed it; the 550 site-found
      emails are a first pass, not human confirmation.

### Product

- [ ] Mobile-first map, search, state/city filters and "open now".
- [ ] Shop page with source, last-checked date, contact links and claim CTA.
- [ ] Event submission and event display, even if the first events are manually reviewed.
- [ ] Empty, loading and data-outage states; a stale-data banner.
- [ ] Analytics events for search, shop view, outbound click, claim start and report.

### Data operations

- [ ] Weekly OSM refresh; monthly or quarterly Overture refresh.
- [ ] Monthly deep contact pass; retry transient failures only.
- [ ] Closure detection: report queue, `operating_status`, and a manual review list.
- [ ] Dedupe review for OSM/Overture cross-source matches.
- [ ] Coverage report (`scripts/coverage-gaps.mjs`) generated and reviewed with every build.
- [ ] Every supplemental source has a licence note, a source URL and a review CSV.
- [ ] Backup of `data/outreach-log.csv`; never rebuild it from the directory.

### Growth

- [ ] Three city-guide templates, starting with Seattle, New York and Chicago (10+ site-found
      shops each).
- [ ] 25–50 claimed shops and 10 submitted events before a public launch.
- [ ] Five association conversations and three signed pilot partners.
- [ ] A newsletter waitlist, not a send schedule.

### Metrics to watch

- Coverage: shops with a working website, phone or email.
- Freshness: share checked in the last 90 days.
- Activation: searches that end in a shop view or outbound click.
- Contribution: claims, corrections, event submissions per 1,000 visitors.
- Retention: returning readers and saved lists.
- Partnership: claimed shops per partner, events per shop.

## Data roadmap

1. **Now:** the deep crawl, the Overture US extract and its city/postcode pass are complete.
   Verify the 10,296 unverified dataset-supplied emails, 9,820 from Overture and 476 from OSM
   tags (MX check, then a manual or site check). Treat Overture-only rows as unverified until
   a second source or the shop confirms them.
2. **Next:** run the coverage report before every data change; cross-source dedupe review;
   closure checks on Overture `operating_status` and OSM `check_date`; verify the dataset
   emails rather than adding rows.
3. **Then:** opt-in member lists from regional associations through `scripts/import-source.mjs`;
   shop-submitted corrections as the durable freshness source. Wikidata is not a coverage
   source: only 196 of its 2,415 US "book vendor" items have coordinates, and many are defunct.
4. **Later:** event feeds from shops or their existing ticketing tools; no scraping of event
   pages without permission.

## Suggested sequence (no launch)

| Weeks | Work | Output |
| --- | --- | --- |
| 1–2 | Data QA, Overture review, gap report | A directory we can defend |
| 3–4 | Claim-listing prototype and event spec | Owner-facing intake |
| 5–6 | 25-shop pilot in three cities | Claims, 10 events, testimonials |
| 7–8 | Association packets and Bookshop.org/Libro.fm link test | 5 conversations, 3 pilots |
| 9–12 | City-guide templates and a 100-reader soft beta | Retention and contribution data |

**Launch gate:** at least 10 site-found shops in each of Seattle, New York and Chicago
(currently 28, 24 and 14), 1,000 site-found emails in total (currently 550), at least 10% of
independent shops with a site-found or human-verified email (currently 550 site-found, 3.6%),
50 claimed listings, three partner organizations, legal pages live, and a data refresh within
the last 30 days. Until then, keep improving coverage rather than opening the doors.

## Related plans

- `docs/data-sources.md` — evaluated sources and licences, the lawful coverage ladder, and a
  scraper decision checklist. It concludes that association opt-in lists, shop submissions and
  city-level completeness beat another national harvest.
- `docs/growth-playbook.md` — the communities worth participating in and their rules, book-app
  integrations, the social profiles to secure, free marketing and a 90-day launch sequence.
- `docs/mobile-app.md` — the PWA-first path to iOS and Android, the read API contract, deep
  links, offline behaviour and store-review requirements.
- `docs/feedback.md` — how to collect sentiment, read it without overfitting, and turn themes
  into a roadmap.

## Open questions

1. Which of Seattle, New York and Chicago gets the first city-guide build, and does the original
   Singapore prototype stay separate from this US directory?
2. Is the first product a consumer map or an owner-facing claim/events tool? The claim flow may
   be the better first release because it improves the data and creates partnerships.
3. Who owns email sending and compliance? Keep it outside this repository until that owner and
   the domain authentication exist.
4. What is the editorial standard for "independent"? The current rule treats a brand tag or a
   known chain name as chain; publish the list and allow correction.
5. What share of the 13,767 Overture-only rows needs a second-source spot check before launch?
   The current extract already applies a 0.6 confidence floor; it is not a reviewed subset.
