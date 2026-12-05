# US bookstore directory — coverage report

Generated 2026-12-05T00:35:13.319Z from 56 harvest files (1 OpenStreetMap, 55 Overture Maps Places).

This is **OpenStreetMap and Overture Maps Places coverage**, not a census of every US bookshop.
Overture-only rows come from a lean extract with no street address, phone or social fields;
most have a city and all have a state, but they have not been checked against the shop.
Stores missing from both datasets, association members that are not mapped, and shops not
categorized as a bookstore are absent. The ABA member directory is the next source to add.

OpenStreetMap data © OpenStreetMap contributors, ODbL 1.0. Overture Maps Places is
CDLA-Permissive 2.0 for Meta/Microsoft records and Apache-2.0 for Foursquare records;
a published database that combines both must stay ODbL. Supplemental sources keep their
own terms and are listed with their licence below. Do not scrape Google Maps or Yelp.

## Totals

- Bookshops: **19151** (15035 independent, 4116 chain)
- Sourced from OpenStreetMap: 5384
- Sourced from Overture Maps Places: 16545
- Listed in both sources: 2778
- Overture-only records (not yet matched to OSM): 13767
- Sourced from a supplemental directory: 0
- Supplemental-only records (not matched to OSM or Overture): 0
- With a city: 17709 (92%)
- With a website: 15109 (79%)
- With a phone (OSM or site-enriched; lean Overture rows omit phones): 1938 (10%)
- With an email (OSM, a licensed dataset, or the shop's own site): 10846 (57%)
- Email found on the shop's own site (not human-confirmed): 550
- Email supplied by Overture Maps Places: 9820
- Email supplied by a supplemental directory: 0
- Email from OSM tags: 476
- Email with no recorded source: 0
- With a social profile (OSM or site-enriched; lean Overture rows omit socials): 958 (5%)
- Reachable somehow (web, phone, email, social): 16381 (86%)
- With opening hours: 2204 (12%)
- Duplicate listings merged: 2876

Overture release: 2026-11-18.0.

## Supplemental sources

None imported. Use `node scripts/import-source.mjs` for a permitted member list,
partner export or shop submission file.

## By state

| State | Shops | Independent | City | Website | Email |
| --- | ---: | ---: | ---: | ---: | ---: |
| CA | 2108 | 1712 | 1880 | 1644 | 1066 |
| NY | 1304 | 1073 | 1222 | 1094 | 745 |
| TX | 1244 | 864 | 1159 | 949 | 681 |
| FL | 968 | 711 | 910 | 763 | 497 |
| PA | 836 | 654 | 788 | 688 | 488 |
| IL | 689 | 525 | 657 | 566 | 402 |
| OH | 660 | 526 | 605 | 512 | 370 |
| MI | 651 | 548 | 605 | 529 | 392 |
| NC | 635 | 506 | 588 | 484 | 364 |
| WA | 560 | 470 | 498 | 444 | 346 |
| MA | 537 | 418 | 501 | 452 | 309 |
| VA | 535 | 406 | 495 | 439 | 299 |
| GA | 511 | 380 | 473 | 406 | 288 |
| NJ | 417 | 298 | 385 | 343 | 215 |
| IN | 408 | 317 | 382 | 320 | 255 |
| OR | 408 | 347 | 382 | 327 | 260 |
| TN | 394 | 303 | 372 | 311 | 234 |
| CO | 385 | 310 | 357 | 302 | 222 |
| MO | 360 | 294 | 332 | 286 | 233 |
| WI | 353 | 299 | 332 | 279 | 224 |
| MN | 342 | 278 | 318 | 277 | 210 |
| AZ | 320 | 252 | 289 | 249 | 154 |
| MD | 308 | 239 | 290 | 249 | 173 |
| SC | 281 | 209 | 258 | 213 | 156 |
| KY | 264 | 197 | 245 | 203 | 150 |
| AL | 261 | 178 | 244 | 208 | 147 |
| CT | 236 | 180 | 225 | 191 | 140 |
| OK | 223 | 176 | 211 | 167 | 139 |
| LA | 211 | 156 | 192 | 162 | 111 |
| IA | 208 | 171 | 191 | 164 | 138 |
| ME | 202 | 174 | 193 | 153 | 112 |
| UT | 193 | 118 | 178 | 157 | 104 |
| KS | 185 | 148 | 168 | 142 | 111 |
| AR | 179 | 140 | 172 | 132 | 109 |
| NM | 165 | 146 | 144 | 120 | 85 |
| NH | 147 | 109 | 135 | 110 | 81 |
| NV | 140 | 114 | 133 | 116 | 78 |
| MS | 135 | 103 | 132 | 97 | 75 |
| WV | 125 | 96 | 111 | 89 | 67 |
| PR | 114 | 103 | 92 | 55 | 65 |
| MT | 111 | 101 | 103 | 83 | 70 |
| NE | 109 | 82 | 105 | 85 | 63 |
| ID | 108 | 87 | 101 | 78 | 61 |
| VT | 92 | 80 | 85 | 77 | 70 |
| RI | 80 | 64 | 75 | 65 | 45 |
| DC | 71 | 52 | 60 | 58 | 31 |
| HI | 71 | 58 | 61 | 51 | 29 |
| AK | 68 | 62 | 57 | 49 | 46 |
| DE | 58 | 46 | 56 | 41 | 34 |
| ND | 57 | 44 | 50 | 42 | 32 |
| WY | 57 | 51 | 54 | 45 | 30 |
| SD | 56 | 49 | 51 | 39 | 35 |
| VI | 6 | 6 | 3 | 2 | 3 |
| GU | 4 | 4 | 3 | 1 | 1 |
| MP | 1 | 1 | 1 | 1 | 1 |

## Harvest freshness

| State | OSM snapshot |
| --- | --- |
| US | 2026-12-02T20:31:55Z |
