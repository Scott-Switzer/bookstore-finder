# Growth playbook: communities, book-app integrations, social and free marketing

Research memo, December 2026. Counts are approximate and change; rules are the part that
matters. Nothing here authorises posting, scraping or messaging anyone. Every channel has
its own gatekeeper.

## Positioning

> **Find the independent bookshop that fits you — nearby, open now, with the events and
> staff picks that make it worth the trip.**

The product is not "another Goodreads". It is the local layer those apps do not have:
which shop, in which neighborhood, open when, with what going on. That framing makes
book-app integrations complements rather than competition.

## Who to target first

The data picks the order, not a hunch:

1. **Seattle** — 119 shops, 101 indie, 28 site-found emails, 5 indie shops with no
   contact channel. Best launch ratio in the country.
2. **New York City** — 425 shops in the five-borough aggregate, 363 indie, 24 site-found.
3. **Chicago** — 187 shops, 160 indie, 14 site-found.
4. **Portland, OR** — 122 shops, 108 indie, 10 site-found. The alternate.

Run `node scripts/coverage-gaps.mjs` for the current city table before choosing.

## Communities: where readers and booksellers actually are

### Reddit

Reddit is the highest-intent free channel and the easiest to get wrong. Treat it as a
place to answer questions, not a place to drop links.

| Community | Approx. size | Promotion rule | What to do |
| --- | ---: | --- | --- |
| **r/books** | ~27M | Promotion only as a self/text post, disclosed, 9:1 non-promo history, with a discussion reason. No surveys or market research. | One "I mapped every indie bookstore in the US" story post, months apart, with real data and replies. |
| **r/suggestmeabook** | ~3.3M | "No self-promotion — you will be banned." | Answer requests with shop recommendations only if a shop is genuinely relevant. No links. |
| **r/booksellers** | ~1.9K | No marketing. Professional booksellers only. | Listen. Do not post a launch. |
| **r/bookstoreowners** | ~800 | Owner Q&A; no published promo allowance. | Ask what data they wish customers had. Never pitch in the thread. |
| **r/nyc** | ~1M | Rule 7(b) explicitly welcomes a relevant app/site/program **with app/site flair**; surveys and social links are banned. | One flaired NYC guide post, after participating. |
| **r/AskNYC** | ~500K | No promotion, no soliciting. | Recommendations only, no links. |
| **r/chicago** | ~650K | "Don't just promote, participate": at most one promo post a month; participate more than you promote. | One monthly post at most; a Chicago guide, not a launch announcement. |
| **r/AskChicago** | ~170K | Ads and solicitation removed. | Nothing promotional. |
| **r/Seattle** | ~600K+ | Rule 6 bans app/site promotion outside the weekly thread. Use **Self-Promotion Saturday**. | Post in the Saturday thread; contribute elsewhere first. |
| **r/AskSeattle** | ~100K+ | No sales, classifieds or job posts. | Nothing promotional. |

Ground rules:

- Read the sidebar and wiki before posting; rules change.
- Disclose that you built the thing. Do not astroturf with alternate accounts.
- Answer three real questions for every one thing you share.
- Modmail first when a rule is ambiguous.
- Never buy upvotes, run mass DMs, or post the same text across subreddits.
- Reddit's sitewide spam policy applies on top of each community's rules.

### BookTok, Bookstagram, BookTube

| Community | Tag | What it is good for |
| --- | --- | --- |
| BookTok | `#BookTok` (50M+ posts) | Short "bookshop tour" and "best indie in [city]" videos |
| Bookstagram | `#Bookstagram` (~127M posts), `#bookrecs`, `#indiebookstore` | Shop photos, staff-pick carousels, city guides |
| BookTube | `#BookTube` | Longer city guides and bookseller interviews |
| Goodreads groups | "Booktok & Bookstagram" (~30K), genre groups | Discussion, not link drops |
| Discord | Book-tag directories; each server has its own rules | Only after reading `#rules`; many ban unsolicited promo |

Creator seeding works better than ads: offer a free city guide, a shop crawl itinerary,
or a small thank-you — and require clear disclosure. Paid, gifted or early-access
promotion needs an FTC-compliant disclosure (16 CFR 255.5). Free app access counts.

### Bookseller spaces

- **ABA BookWeb forums** — member-only; the ABA moved its Discord groups to BookWeb.
  Membership starts around $199/year. A member benefit is the ask, not a scraped list.
- **SIBA Discord** — members only, invite through the membership coordinator.
- **Regional associations** — CALIBA, PNBA, MIBA, GLIBA, NAIBA, NEIBA, MPIBA, SIBA, SEBA.
  Their newsletters and conferences are the warmest route to a pilot.
- **Local book clubs and library friends groups** — ask the library, not a scraped email
  list.

## Book-app integrations: what is actually possible

| Platform | Public API? | User shelves | What to build | Constraint |
| --- | --- | --- | --- | --- |
| **Goodreads** | No new keys since 8 Dec 2020; RSS retired Oct 2026 | CSV export/import only | "Import your Goodreads CSV" and link out to book pages | Terms prohibit data mining and commercial use; no live sync |
| **The StoryGraph** | No public API | CSV import/export | CSV import; link out | "An API" is a long-term roadmap item; terms prohibit commercial ingestion |
| **Fable** | No public API | CSV import; no documented export | Link out; accept a Goodreads CSV | Terms prohibit systematic retrieval |
| **Hardcover** | **Yes** — GraphQL (beta), personal token and OAuth | Read/write library, status, progress, lists | **Best two-way sync**: OAuth connect, import shelves, show "your next read" near a shop | Beta API may change; user-owned data only with consent |
| **Open Library** | **Yes** — REST, no key for reads | Public reading log read-only; lists API | Book metadata, ISBN lookup, covers, import | CC0 metadata; 1 req/sec default, 3/sec with a UA; not a bulk backend |
| **Google Books** | Yes — API key; OAuth for private shelves | Read/write bookshelves | Metadata and preview links | Branding rules; quotas per project |
| **Bookshop.org** | No catalog API | None | Affiliate links `bookshop.org/a/{id}/{isbn}` | 10% non-bookstore, up to 15% enhanced, 30% for ABA member stores |
| **Libro.fm** | No catalog API | None | Affiliate links to audiobooks | 10% audiobooks, 30% new memberships, via Awin; 30-day cookie |
| **BookWyrm** | ActivityPub/RSS, no central API | CSV and full account export | Later: federated reading log links | Instance-specific rules; software licence is not a data licence |

### The integration sequence that makes sense

1. **Link-out layer (now).** Every shop page links to its own site and, where the shop
   already has one, its Bookshop.org or Libro.fm page. Never imply a shop is a partner.
2. **CSV import (MVP).** Let a reader upload a Goodreads/StoryGraph/Fable export. Parse
   locally, preview, map ISBNs through Open Library. This gives personalization without a
   partnership or a privacy problem.
3. **Open Library metadata (MVP).** ISBN → title, author, cover. Cache; respect the rate
   limit; link back.
4. **Hardcover OAuth (v2).** Two-way shelf sync for readers who live there. Scope the
   token narrowly, store it server-side, and offer disconnect/delete.
5. **Affiliate revenue (v2).** Bookshop.org and Libro.fm links with clear disclosure.
   Physical books are outside Apple/Google in-app purchase; digital audiobooks and
   ebooks are not — see the mobile plan.

Do **not** scrape Goodreads, StoryGraph, Fable or BookWyrm to build a catalog. Their
terms prohibit it, and the data ages badly.

## Social profiles to secure

Check availability and reserve the same handle everywhere before launch. Do not promise a
handle in public until it is secured.

| Priority | Platform | Use |
| --- | --- | --- |
| 1 | Instagram | Shop photos, staff-pick carousels, city guides, Reels |
| 2 | TikTok | 20–40 second shop tours and "bookstore of the day" |
| 3 | Reddit | A real account with history; participate in city and book subs |
| 4 | Pinterest | City-guide pins and "bookshop aesthetic" boards; long tail traffic |
| 5 | YouTube Shorts | Repurpose TikToks; longer city guides later |
| 6 | Bluesky / Mastodon | Bookish communities; low cost, early-adopter goodwill |
| 7 | Facebook Page | Local groups, library and festival cross-posts; events |
| 8 | LinkedIn | Bookseller associations, B2B partnerships, press |

Profile kit:

- Name: `Bookloop` (check the handle on every platform; add a city or `app` suffix only
  if necessary).
- Bio: "Find independent bookshops near you — hours, events, staff picks. Built with
  booksellers."
- Link: one city-guide landing page, not the app store.
- Pinned post: the map and the promise, plus how to suggest a shop.
- Visual: one shop photo, one map fragment, one staff-pick card. No generic stock.

## Free and low-cost marketing that fits this product

| Channel | Cost | What to do | Caveat |
| --- | --- | --- | --- |
| **SEO city pages** | Build time | One genuinely useful page per city: shops, neighborhoods, hours, events, transit | Google's doorway policy penalises near-identical pages with the city swapped; each page needs real local content |
| **Local press** | Free | Data story: "we mapped 19,151 bookstores"; founder + bookseller angle; 2 weeks' lead | Editorial discretion, no guaranteed coverage |
| **ALA / library newsletters** | Free submission | AL Direct and American Libraries accept news from non-members | No guarantee; follow their submission rules |
| **Association newsletters** | $0–500 | MIBA/PNBA/SIBA sell banners and sponsored newsletter slots; ABA has free classifieds for members | Some require links to indie-supporting sales channels |
| **Podcast guesting** | Usually free to pitch | Offer a specific topic: "what the data says about indie bookstores"; bring a bookseller | Some shows charge for guaranteed slots; never pay for undisclosed coverage |
| **Newsletter swaps** | Free | Mutual mention to each list; no list sharing | Permission is mandatory; never import a partner's list |
| **Product Hunt** | Free | Launch only if there is a working product | **Directories/lists are explicitly not featured**; do not plan around it |
| **Show HN** | Free | "Show HN: I mapped every indie bookstore in the US" with a working link | Must be tryable now, no landing page; be present to answer |
| **Nextdoor** | Free page | Neighborhood recommendations and local shop posts | Requires a real address and verification; an online-only app may not qualify |
| **Google Business Profile** | Free | Not applicable | Online-only businesses are ineligible |
| **QR cards and window decals** | Print cost | "Find us on Bookloop" card at the register; a shop-specific QR | Ask first; make it opt-in and free |
| **Library and festival partnerships** | Free | City-guide cross-promotion, book-club kits, author-event pages | Start with one library system, not a national ask |
| **Book-club kits** | Design cost | A one-page "book club in [city]" guide with shop, room, and contact | Verify the shop's details before publishing |

### A 90-day launch sequence

**Days 0–30 — make the product worth sharing**

- Ship the Seattle city guide; fix the 5 indie shops with no contact channel.
- Publish the coverage report and the "how we built the map" post.
- Secure handles; post 3×/week: one shop, one staff pick, one neighborhood.
- Email 10 Seattle shops a one-paragraph claim invitation; no bulk send.

**Days 31–60 — earn the first community**

- One r/Seattle Self-Promotion Saturday post; answer every comment.
- One r/nyc flaired guide post; one r/chicago post at most.
- Pitch two local outlets with the data story.
- Ask CALIBA and PNBA for an opt-in member export.
- Run a 20-person reader survey and the feedback pipeline.

**Days 61–90 — turn usage into partnerships**

- Publish the NYC and Chicago guides.
- Host or co-host one bookstore event; collect emails with consent.
- Launch the referral loop: a shop shares its listing, readers see "claimed".
- Apply to Bookshop.org and Libro.fm affiliate programs; add disclosed links.
- Decide on the mobile app based on repeat usage, not applause.

## Metrics that tell you whether it is working

| Stage | Metric | Why |
| --- | --- | --- |
| Acquisition | City-guide sessions from search and community posts | Are the pages findable? |
| Activation | Search → shop view → outbound click | Is the map useful? |
| Contribution | Shop claims, corrections, event submissions per 1,000 visits | Is the data getting better? |
| Retention | Returning readers, saved lists, event RSVPs | Is there a reason to come back? |
| Partnership | Claimed shops per partner, events per claimed shop | Are associations working? |
| Revenue | Affiliate clicks and conversion by shop | Is the model real? |

Do not optimise follower count. A city guide with 200 readers who click through to shops
is worth more than 20,000 passive followers.

## What not to do

- Do not scrape Google Maps, Yelp, Bookshop.org, Libro.fm, Goodreads, StoryGraph or
  Fable. Their terms prohibit it and the data is not yours to redistribute.
- Do not buy an email list, mass-DM booksellers, or post the same launch text in ten
  subreddits.
- Do not astroturf, buy upvotes, or ask friends to post fake recommendations.
- Do not promise "verified" hours or accessibility until a human or the shop confirmed
  them.
- Do not make an online-only app's city pages identical templates; that is a doorway
  page, not a guide.
- Do not charge shops for placement. The promise is an open, ordered directory.

## Open questions

1. Which handle is actually available, and is it worth a small purchase?
2. Who owns community replies? A founder voice is better than a brand voice, but it has
   to be consistent.
3. Is the first city guide a standalone page or part of the app? SEO argues for a public
   page; retention argues for the app.
4. Which association will move first, and what does it want in return?
5. Is affiliate revenue worth the disclosure and store-compliance cost at this stage?
