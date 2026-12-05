# Permission-request templates

Use these for a named association or shop, after checking its current rules. Send them from a
real address, keep the reply, and do not add a member who opts out. Nothing here authorises
mass email, scraping or publishing a member-only field. For this pilot, attribution and
removal are manual commitments handled by the sender; the public claim/correction flow is
still being built, so record a direct contact for requests.

## Regional bookseller association

**Subject:** Permission to include [Association] member shops in Bookloop

Hi [Name],

I am building Bookloop, a free directory that helps readers find independent bookshops nearby.
We already combine OpenStreetMap and Overture Maps listings, but association members are often
missing or out of date.

Would [Association] be willing to share an **opt-in member export** (CSV or JSON) containing the
public listing fields: shop name, street address, city, state, ZIP, coordinates if available,
website, public phone, public email, Instagram/Facebook, opening hours, and whether the shop is
independent? A correction/removal contact would help too.

We will use the export only to list bookshops. We will not sell or rent it, publish the raw file,
or add a member who has opted out. We will credit [Association] in our source notes, link to
your site, and remove or correct a listing within five business days of a request. These are
manual pilot commitments; the public correction form is not live yet.

Please confirm that [Association] permits us to publish those fields in Bookloop and to combine
them with OpenStreetMap/Overture data, and tell us what attribution or ODbL notice to display.
What permission wording should we record, and which fields are you able to share? A sample of
ten rows is enough to start.

Thank you,
[Name]
[Email] · [Phone] · [Bookloop URL]

## Partner shop

**Subject:** May we confirm [Shop]'s free Bookloop listing?

Hi [Name],

Bookloop is a free directory for finding independent bookshops. We currently show [Shop] at
[address] with [website or "no website yet"].

May we confirm the public details readers should see: address, opening hours, phone, a public
email, Instagram/Facebook links, and whether you have events or staff picks you would like
listed? May we publish those fields in Bookloop and combine them with our map data? If you
would rather not be included, reply "remove" and we will remove the listing within five
business days; this is a manual pilot process, not an automated public form.

We do not scrape reviews or photos, and we will not add you to a mailing list or sell your
details. A reply confirming the fields above is enough for us to record your permission.

Thank you,
[Name]
[Email] · [Bookloop URL]

## Record before importing

- Who granted permission, their role, the date, and the exact permission or licence wording.
- The source URL and the fields the source allows us to publish.
- The opt-out/removal contact and the promised response time.
- That reviews, photos and member-only data are out of scope unless explicitly permitted.
- Run `scripts/import-source.mjs` with the permission note in `--license`, review the
  `*-review.csv`, and keep the source JSON local (it is gitignored because it can contain
  partner emails). See [`data/extra-sources/README.md`](../data/extra-sources/README.md).
