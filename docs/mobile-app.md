# iOS and Android: the shortest credible path

Planning memo, December 2026. No native app is built yet. The web prototype now ships a PWA
shell (manifest, icons and a local shell service worker); the read API, accounts and native
wrappers are still ahead. This is the sequence that gets to the App Store and Google Play
without doubling the team, and the preparation the web product should do now so the app is
not a rewrite.

## The decision

**Ship a PWA first. Build the native app with Expo + React Native when the retention loop
is proven.**

Why:

- The core loop — find a shop, see hours, open a map, save a list — works on the web. A
  PWA can be installed from the browser, indexed by search, and updated without review.
- Apple rejects thin catalog or link-farm apps under guideline 4.2. A native app needs
  app-like utility: offline access, saved lists, notifications, barcode/cover scanning,
  or a reading log. Those are exactly the features worth building once people come back.
- Expo is the pragmatic small-team choice: one TypeScript codebase, native UI, EAS Build
  and Submit, and an escape hatch to Swift/Kotlin through Expo Modules when needed.
- A PWA is also the cheapest way to test whether the city-guide and shop-page loop
  retains anyone before paying for store accounts and maintaining two binaries.

Sources: [React Native: getting started](https://reactnative.dev/docs/environment-setup),
[Expo: why Expo](https://expo.dev/blog/why-expo-is-a-great-fit-for-new-and-existing-react-native-apps),
[Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/),
[Google Play spam policy](https://support.google.com/googleplay/android-developer/answer/9899034).

## What is already in the web product

- `manifest.webmanifest` and `icons/` make the site installable from Chrome, Edge and
  Safari's Add to Home Screen. `pwa.js` registers `sw.js` after load.
- `sw.js` uses an explicit shell allowlist (`index.html`, `events.html`, CSS, JS and icons)
  and is network-first, with the cache as the offline fallback. Leaflet, map tiles and
  anything under `/api/`, `/v1/` or `/data/` stay network-only, so a future personalized
  API response cannot be cached by accident. The fictional `prototype-data.js` is part of
  the shell for now; remove it from `SHELL` when the real read API replaces it. Bump
  `CACHE` when the shell list changes.
- This is a testing shell, not the final app: the listings are still fictional prototype
  data. It proves installability and the offline fallback before the read API exists.

These decisions are cheap now and expensive later.

### 1. A read API, not a database in the browser

The app should never ship a 19,000-row JSON file. Put a small read API in front of D1:

```
GET /v1/shops?lat=&lng=&radius=&state=&city=&q=&tags=&openNow=&limit=&cursor=
GET /v1/shops/:id
GET /v1/cities/:state/:city
GET /v1/events?state=&city=&from=&to=
GET /v1/sync?since=            # changed shops since a timestamp, ETag
```

Response fields: `id`, `name`, `city`, `state`, `lat`, `lon`, `website`, `phone`,
`email` (only if the shop published it for enquiries), `instagram`, `facebook`,
`openingHours`, `isIndie`, `source`, `sourceUrl`, `checkedAt`, `tags`, `photoUrl`.

Never expose a dataset email as if it were verified. Add `contactStatus`:
`site-confirmed`, `directory`, `unknown`.

### 2. Stable IDs and source attribution

The directory already gives every row a stable id: `osm-node-…`, `overture-…`,
`<source>-…`. The app must use that id in deep links, saved lists and analytics. Changing
ids breaks saves and shared links.

Every shop page needs a source line and a last-checked date. That is an ODbL requirement
for OSM-derived data and a trust feature for readers.

### 3. Deep links and a public URL for every object

```
https://bookloop.app/shop/<id>
https://bookloop.app/city/seattle-wa
https://bookloop.app/event/<id>
```

These URLs are the universal-link/app-link targets and the SEO surface. On iOS, add the
associated-domains entitlement; on Android, an intent filter with `autoVerify`. Test that
a link opens the app if installed and the website otherwise.

### 4. Offline-first data for the places a reader saves

Cache: the last city they viewed, their saved shops, and the next 30 days of events.
Show the `checkedAt` date and a clear "offline copy" state. Do not show stale hours as if
they were live.

### 5. Accounts and deletion

If the app has accounts, it must offer in-app account deletion (Apple 5.1.1(v); Google
Play requires both in-app and a web resource). Prefer Sign in with Apple alongside any
other login (Apple 4.8). A guest mode that keeps lists on-device is simpler and defers
the problem.

### 6. Analytics from day one

Events: `search`, `filter_apply`, `shop_view`, `outbound_click`, `directions`,
`save_shop`, `share_shop`, `event_view`, `claim_start`, `report`. Include the city and
the source of the shop. Never send an email address or precise location to analytics.

## Native app architecture

```
Expo Router (file-based screens)
  ├── Map / list (MapLibre or Google/Apple maps)
  ├── Shop page (hours, source, contact, save, share)
  ├── City guide (curated shops, events, neighborhoods)
  ├── Saved lists (local first, synced when signed in)
  ├── Events (push + calendar)
  └── Settings (account, location, notifications, deletion)

Shared package
  ├── API client + generated types
  ├── domain model (Shop, Event, List)
  └── formatting (hours, distance, attribution)

Backend
  ├── /v1 read API (Workers + D1)
  ├── auth (Sign in with Apple / Google / email)
  ├── claims and reports (moderated)
  └── push tokens (Expo push or APNs/FCM)
```

Use a monorepo only if it stays one install. A shared `packages/domain` with TypeScript
types prevents the app and web from disagreeing about a shop.

## Feature sequence

### MVP (app-like, not a web wrapper)

- Map with clustering, current location, "open now".
- Search by city, ZIP and shop name; filter independent / used / events / café.
- Shop page with hours, source, last-checked date, directions, call, website, Instagram.
- Save shops to a local list; share a shop or a list.
- City guide with 10–20 curated shops and upcoming events.
- Offline cache for saved shops and the current city.
- Account deletion and a privacy policy link.

### v1.1

- Goodreads/StoryGraph/Fable CSV import (local parse, ISBN match through Open Library).
- Hardcover OAuth for readers who want a live shelf.
- Push: "a new shop opened near you", "an event at a shop you saved".
- Barcode/cover scan to add a book to a list.
- Home-screen widget: "open bookshops near me".

### v1.2

- Book-club and event RSVP.
- Shop claim flow with a verified owner badge.
- Offline city packs for travel.
- Accessibility details, verified by the shop.

## Store readiness checklist

| Item | Apple | Google Play |
| --- | --- | --- |
| Account | Apple Developer Program, $99/year | Play Console, $25 one-time |
| New-account testing | n/a | Personal accounts created after 13 Nov 2023: closed test with 12 testers for 14 days before production |
| Minimum functionality | 4.2: more than a repackaged website; 4.2.2: not a collection of links | Spam/affiliate policy: not primarily a webview or affiliate funnel |
| UGC (reviews, lists, photos) | 1.2: filtering, reporting, blocking, contact, moderation | UGC policy: terms acceptance, reporting, ongoing moderation |
| Account deletion | In-app deletion (5.1.1(v)) | In-app and a web resource |
| Login | Offer an equivalent privacy-preserving login (4.8) | No equivalent rule, but offer Google/email |
| Physical goods | Bookshop.org links are physical goods; use a non-IAP payment path (3.1.3(e)) | Physical goods must not use Play Billing |
| Digital goods | Ebooks/audiobooks generally require IAP or an entitlement (3.1.1/3.1.3) | Digital goods generally require Play Billing |
| Privacy | App privacy nutrition label; location purpose string | Data safety form; location disclosure |
| Review time | 50% under 24h, 90% under 48h (Apple's stated goal) | New apps can take up to 7 days or longer |

Practical review strategy: make the app useful without affiliate links. A saved list, an
offline city guide and an event reminder are utility. A page of "buy this book" links is
not.

## What to build on the web first (the PWA)

- `manifest.webmanifest`: name, short name, icons 192/512, `start_url`, `display:
  standalone`, theme colour.
- A service worker that caches the shell, the last city and saved shops; never cache a
  personalized API response publicly.
- `Add to Home Screen` guidance on iOS (Share → Add to Home Screen; no install prompt).
- Web push only after iOS 16.4+, and only from an installed web app; ask after a useful
  action, not on first load.
- A share sheet that produces the public shop URL, not an app-store link.

## Cost and timeline for a small team

| Phase | Work | Rough time |
| --- | --- | --- |
| PWA | Manifest, offline cache, city guide, saved list | 1–2 weeks |
| API | Read endpoints, caching, ETag, analytics | 1–2 weeks |
| Expo MVP | Map, search, shop page, saved list, city guide | 3–5 weeks |
| Store submission | Screenshots, privacy forms, review fixes | 1–2 weeks, plus review |
| v1.1 | CSV import, push, widget, barcode | 3–4 weeks |

Costs: $99/year Apple, $25 Google, plus a Mac for iOS builds (or EAS Build in the cloud).
Do not budget for a designer, a second codebase, or paid acquisition until retention is
measured.

## What not to do

- Do not ship a WebView wrapper. Both stores reject thin wrappers; users do too.
- Do not ask for location on first launch. Explain the benefit and ask when the map opens.
- Do not build a social feed or reviews at launch. Moderation is a full-time job.
- Do not sync Goodreads by scraping. Use the CSV export the reader owns.
- Do not put dataset emails in the app as contact buttons until they are verified.
- Do not promise "verified hours" from a dataset with no `checkedAt`.
