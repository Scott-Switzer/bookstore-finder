# Coverage gaps — where to work next

Generated 2026-12-05T00:26:42.660Z from `data/us-bookstores.json` (19,151 rows).

This report is deliberately about **verified contactability**, not row count. A directory
that adds more unverified rows makes the outreach queue worse, not better.

## The headline

- Listings: **19,151** (15,385 independent)
- BLS QCEW benchmark: 7,843 establishments (NAICS 459210: book retailers and news dealers, private)
- Listings per benchmark establishment: **2.44×**
- Reachable by any channel: 16,381 (86%)
- No email, website, phone or social: 2,770
- Email found on the shop's own site: 550
- Email supplied by Overture (unverified): 9,820
- Email from OSM tags (unverified): 476
- Email supplied by a supplemental directory: 0
- Email with no recorded source: 0
- Rows with no city: 1,442

> **Read this first.** The directory holds more listings than the official count of private
> employer book retailers. That does not mean every row is a real, open, independent shop: it
> means the next win is **precision and contactability**, not another bulk harvest. Treat the
> duplicate-review and unverified-email columns as the work queue.

The benchmark is not a target. QCEW excludes non-employers and public/university stores, and
it includes news dealers, so it is an order-of-magnitude sanity check rather than a census.

## Priority states by gap score

Gap score weights indie shops with no contact channel (×4), unverified emails (×0.5),
missing cities (×2), indie shops without a website (×1), stale enrichment (×0.25) and same-name
groups that need a duplicate review (×2). It is a prioritization index, not a quality grade.

| State | Listings | Indie | No contact | No website | Unverified email | Missing city | Duplicate groups | Gap score |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| CA | 2108 | 1737 | 302 | 401 | 1016 | 228 | 78 | 2729 |
| TX | 1244 | 906 | 145 | 233 | 660 | 85 | 70 | 1453 |
| NY | 1304 | 1097 | 124 | 190 | 685 | 82 | 49 | 1291 |
| FL | 968 | 736 | 117 | 173 | 484 | 58 | 46 | 1091 |
| PA | 836 | 674 | 80 | 127 | 466 | 48 | 30 | 836 |
| NC | 635 | 516 | 80 | 138 | 354 | 47 | 25 | 779 |
| OH | 660 | 533 | 78 | 128 | 351 | 55 | 19 | 764 |
| IL | 689 | 542 | 68 | 108 | 373 | 32 | 34 | 699 |
| MI | 651 | 556 | 65 | 111 | 372 | 46 | 19 | 687 |
| WA | 560 | 473 | 62 | 93 | 309 | 62 | 27 | 674 |
| GA | 511 | 386 | 64 | 89 | 279 | 38 | 21 | 603 |
| VA | 535 | 414 | 56 | 85 | 272 | 40 | 28 | 581 |
| MA | 537 | 430 | 55 | 73 | 298 | 36 | 22 | 558 |
| IN | 408 | 331 | 45 | 81 | 251 | 26 | 19 | 477 |
| TN | 394 | 312 | 52 | 73 | 227 | 22 | 16 | 471 |
| CO | 385 | 315 | 50 | 73 | 204 | 28 | 16 | 463 |
| OR | 408 | 349 | 45 | 71 | 231 | 26 | 16 | 451 |
| AZ | 320 | 257 | 53 | 65 | 143 | 31 | 13 | 437 |
| NJ | 417 | 304 | 38 | 53 | 205 | 32 | 23 | 418 |
| MO | 360 | 295 | 39 | 63 | 229 | 28 | 6 | 402 |

## Where the directory is thin against the benchmark

| State | Listings | QCEW establishments | Listings / QCEW | Indie | Indie without contact |
| --- | ---: | ---: | ---: | ---: | ---: |
| NC | 635 | 482 | 1.32× | 516 | 80 |
| UT | 193 | 104 | 1.86× | 118 | 21 |
| WV | 125 | 67 | 1.87× | 98 | 25 |
| KY | 264 | 138 | 1.91× | 200 | 34 |
| MD | 308 | 158 | 1.95× | 245 | 33 |
| NY | 1304 | 640 | 2.04× | 1097 | 124 |
| SC | 281 | 138 | 2.04× | 213 | 36 |
| PR | 114 | 55 | 2.07× | 103 | 37 |

## Where the directory is over the benchmark (review for false positives)

| State | Listings | QCEW establishments | Listings / QCEW | Duplicate groups |
| --- | ---: | ---: | ---: | ---: |
| AZ | 320 | 87 | 3.68× | 13 |
| KS | 185 | 54 | 3.43× | 4 |
| OR | 408 | 122 | 3.34× | 16 |
| NV | 140 | 42 | 3.33× | 10 |
| MO | 360 | 110 | 3.27× | 6 |
| ME | 202 | 62 | 3.26× | 5 |
| WA | 560 | 184 | 3.04× | 27 |
| OH | 660 | 218 | 3.03× | 19 |

## City guides: the strongest candidates

Cities with at least 10 listings, sorted by size. Site-found email is the number a city
guide can actually use; dataset email still needs verification.

| City | State | Listings | Indie | Site-found email | Unverified email | Unverified share | Indie without contact |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| New York | NY | 291 | 246 | 16 | 161 | 91% | 19 |
| Chicago | IL | 187 | 160 | 14 | 96 | 87.3% | 12 |
| Los Angeles | CA | 154 | 129 | 3 | 85 | 96.6% | 10 |
| Houston | TX | 126 | 95 | 0 | 68 | 100% | 8 |
| Portland | OR | 122 | 108 | 10 | 70 | 87.5% | 10 |
| Seattle | WA | 119 | 101 | 28 | 53 | 65.4% | 5 |
| Brooklyn | NY | 112 | 102 | 8 | 51 | 86.4% | 11 |
| San Francisco | CA | 104 | 88 | 8 | 54 | 87.1% | 7 |
| Philadelphia | PA | 97 | 86 | 4 | 54 | 93.1% | 6 |
| San Diego | CA | 82 | 70 | 2 | 35 | 94.6% | 6 |
| San Antonio | TX | 79 | 54 | 0 | 33 | 100% | 7 |
| Las Vegas | NV | 75 | 61 | 0 | 43 | 100% | 7 |
| Denver | CO | 69 | 55 | 5 | 32 | 86.5% | 5 |
| Austin | TX | 69 | 54 | 1 | 34 | 97.1% | 3 |
| Minneapolis | MN | 63 | 53 | 7 | 34 | 82.9% | 3 |
| Pittsburgh | PA | 61 | 45 | 4 | 27 | 87.1% | 2 |
| Washington | DC | 60 | 46 | 6 | 23 | 79.3% | 3 |
| Baltimore | MD | 58 | 48 | 2 | 32 | 94.1% | 4 |
| Dallas | TX | 58 | 44 | 4 | 28 | 87.5% | 8 |
| Miami | FL | 57 | 43 | 0 | 20 | 100% | 6 |
| Cincinnati | OH | 57 | 47 | 5 | 25 | 83.3% | 4 |
| Indianapolis | IN | 56 | 49 | 0 | 34 | 100% | 7 |
| Boston | MA | 54 | 42 | 1 | 28 | 96.6% | 3 |
| Nashville | TN | 52 | 43 | 0 | 35 | 100% | 4 |
| Jacksonville | FL | 49 | 33 | 0 | 18 | 100% | 5 |
| Raleigh | NC | 49 | 38 | 1 | 27 | 96.4% | 5 |
| Tucson | AZ | 48 | 38 | 0 | 25 | 100% | 2 |
| Orlando | FL | 48 | 27 | 0 | 17 | 100% | 6 |
| Columbus | OH | 48 | 33 | 0 | 23 | 100% | 2 |
| Sacramento | CA | 47 | 43 | 2 | 24 | 92.3% | 5 |

## Row-level work queue

There are 14,912 independent shops without a site-found email. The full
queue in `data/coverage-workqueue.csv` is balanced across the cheapest action first: crawlable websites
(3,770), dataset addresses to verify
(8,705), social/phone only
(141) and no channel at all
(2,296). The urgency score reflects missing
contact channels and missing city, but the queue is ordered by the action that costs least.
This is a verification list, not a send list.

Review flags mark rows that may not be independent bookshops (comics, campus stores,
Friends-of-the-Library) or that are missing a city. Flags are hints, not verdicts.

Five examples per action, so one hard bucket does not fill the table. The CSV is ordered
by the cheapest action first.

| Urgency | Action | Flags | Shop | City | State | Website | Unverified email |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 80 | crawl-for-email | — | Alaska Center For the Book | Anchorage | AK | https://www.alaskacenterforthebook.org/contact-us-2 | — |
| 80 | crawl-for-email | — | Cook Inlet Book Company | Anchorage | AK | http://cookinleteyewear.com | — |
| 80 | crawl-for-email | — | The Ivy Bookshop | Fairbanks | AK | https://linktr.ee/theivyfbx | — |
| 80 | crawl-for-email | — | Alaska Robotics | Juneau | AK | http://store.alaskarobotics.com | — |
| 80 | crawl-for-email | — | Hearthside Books & Toys | Juneau | AK | https://hearthsidebooks.com | — |
| 70 | verify-dataset-email | — | Alaska Geographic Association | Anchorage | AK | http://www.alaskageographic.org | swarnock@alaskageographic.org |
| 70 | verify-dataset-email | — | Beauty and The Book - Romance Bookstore | Anchorage | AK | — | beautyandthebookak@gmail.com |
| 70 | verify-dataset-email | — | Book Shelf | Anchorage | AK | http://bookshelfwinona.com | bookshlf@mtaonline.net |
| 70 | verify-dataset-email | — | Bosco's | Anchorage | AK | http://www.boscos.com | info@boscos.com |
| 70 | verify-dataset-email | — | Bosco's | Anchorage | AK | http://www.boscos.com | orders@boscos.com |
| 40 | social-or-phone-only | — | Mary Ann's Mostly Books | Apache Junction | AZ | — | — |
| 40 | social-or-phone-only | — | Singing Wind Bookshop | Benson | AZ | — | — |
| 40 | social-or-phone-only | comics | Apache Comics | Mesa | AZ | — | — |
| 40 | social-or-phone-only | — | Dog-Eared Pages Used Books | Phoenix | AZ | — | — |
| 40 | social-or-phone-only | — | Reader's Oasis Books | Quartzsite | AZ | — | — |
| 110 | no-contact-channel | — | Anch BookStore | Anchorage | AK | — | — |
| 110 | no-contact-channel | — | Fairbanks AK Eagle Plaza | Fairbanks | AK | — | — |
| 110 | no-contact-channel | — | The Ivy Romance Bookstore | Fairbanks | AK | — | — |
| 110 | no-contact-channel | — | Already Read | Kenai | AK | — | — |
| 110 | no-contact-channel | — | Top Of The World Art & Collectibles | Alabaster | AL | — | — |

## The work queue

1. **Verify before adding.** The 9,820 Overture emails and
   476 OSM emails are a queue, not a send list. Run an MX check, then a
   site check, and record `emailSource` when an address is confirmed.
2. **Fix the unreachable rows first.** The 2,770 shops with no website,
   phone, email or social are either closed, misclassified, or a real gap worth a phone call.
   Review the largest states first.
3. **Duplicate review.** Same-name groups in one city are either real branches or a missed
   merge. Review them before a city guide ships.
4. **Add only permitted sources.** Association member lists, shop submissions and partner
   exports go through `scripts/import-source.mjs`, which records the licence and source URL.
   Do not scrape Google Maps, Yelp, Bookshop.org, Libro.fm or a closed reader network.
5. **Then fill state gaps.** Use the thin-benchmark table to decide which association or city
   to work with next; do not mass-import another national dataset to move a count.

## Files

- `data/coverage-gaps.csv` — one row per state
- `data/coverage-gaps-cities.csv` — one row per city with at least 10 listings
- `data/coverage-workqueue.csv` — the first 500 indie shops to verify, with a reason per row
- `data/benchmarks/qcew-book-retailers.json` — cached BLS QCEW benchmark (2025/2, fetched 2026-12-04)

Benchmark source: https://www.bls.gov/cew/downloadable-data-files.htm. QCEW is public-domain U.S. government data.

