# Feedback: how to collect it, read it, and turn it into a roadmap

The directory tells you what exists. Feedback tells you what is missing from the product.
This pipeline is deliberately small: it ranks themes and requests from text you are
allowed to read, and it keeps the original quote so a person can check it.

## Where feedback comes from

| Source | How to get it | What it is good for | Permission |
| --- | --- | --- | --- |
| Support email | Export the inbox to CSV | Bugs, corrections, shop claims | The sender wrote to you |
| In-app survey | One question after a useful action | Feature requests, satisfaction | Consent at submission |
| App Store / Play reviews | Store console export | Sentiment, crashes, missing features | Public reviews; follow store terms |
| Reddit | Official API with an approved app | Unprompted language, unmet needs | Approved Data API app; commercial use needs a separate agreement; read the subreddit rules |
| Shop conversations | Notes or a form | What booksellers need, what data is wrong | The shop's permission |
| City-guide readers | Reply-to on the newsletter | Local gaps | Opt-in list only |

Do **not** scrape closed communities, private groups, Discord servers, or review sites
whose terms prohibit collection. A public post is not automatic permission to republish
it; quote with attribution and a link.

## The input format

CSV with any of these columns (aliases are matched):

```csv
source,date,rating,text,url
survey,2026-11-03,2,"Please add a filter for used books.",https://example.org/r/1
reddit:r/books,2026-11-14,,"I wish the map showed which shops are open now.",https://reddit.com/r/books/...
```

- `text` (or `body`, `review`, `comment`, `message`, `content`) is required.
- `rating` is 1–5 and is optional. Do not put Reddit upvotes here; engagement is not a
  rating.
- `date` accepts ISO dates or Unix seconds.
- `url` is optional but makes every quote checkable.
- `source` is optional; the file name is used as the fallback.

JSON is also accepted: a plain array, an object with `items`/`records`/`reviews`, or a
Reddit listing response.

## Commands

```bash
# Read every CSV/JSON in data/feedback
node scripts/feedback-report.mjs

# One export, and write the report somewhere else
node scripts/feedback-report.mjs \
  --input=data/feedback/support-2026-11.csv \
  --out=data/feedback-report.md \
  --csv=data/feedback-themes.csv

# Collect public Reddit posts through the official API
export REDDIT_CLIENT_ID=...
export REDDIT_CLIENT_SECRET=...
export REDDIT_USER_AGENT="bookloop/0.4 by u/your-account"
node scripts/feedback-reddit.mjs \
  --subreddits=books,booksuggestions,Seattle \
  --queries="indie bookstore,bookstore near me,local bookstore" \
  --time=year

# Check the request URLs without credentials
node scripts/feedback-reddit.mjs --dry-run
```

The Reddit collector uses a registered script app and the client-credentials flow. It stores
the post title, body, permalink and engagement counts, one request at a time. It deliberately
drops author names: the permalink is enough to check a quote. It does not post, vote, message
or read private data.

Treat the raw export as transient. Keep it only as long as the analysis needs, store it under
`data/feedback/` (gitignored), and delete it after the report. If a post is removed, remove the
stored text too; do not republish post bodies. Reddit's Data API terms require an approved app
and a separate agreement for commercial use.

## What the report contains

- **Overall sentiment** — positive / neutral / negative and an average on -1..+1.
- **Themes** — mentions, share, average sentiment, negative items and how many feature
  requests mention the theme.
- **Feature requests** — the original sentence, how often it appears, and its themes.
- **Sources and months** — whether one subreddit or one bad week is driving the result.
- **Quotes** — the most negative and most positive example for the top themes, with a
  source link where one exists.

## How to read it without fooling yourself

1. **Read the quotes first.** A theme with 40 mentions can be one viral thread. A request
   with two mentions can be the most valuable thing a bookseller said.
2. **Sentiment is a sort order, not a measurement.** The lexicon does not understand
   sarcasm, context or code-switching. Use it to find the negative pile, then read it.
3. **Themes overlap.** One review can mention search, hours and events.
4. **Self-selection is the whole sample.** Reddit users, App Store reviewers and survey
   respondents are not the market.
5. **Do not compare counts across sources.** A subreddit with 27M members produces more
   posts than a 20-person survey, not more truth.
6. **Ask before you infer.** For the top three themes, talk to five readers and five
   booksellers. The report tells you who to talk to.

## From themes to a roadmap

Score each candidate on four axes, 1–5:

| Axis | Question |
| --- | --- |
| Frequency | How many independent people hit this? |
| Severity | Does it block the core job (find a shop, trust the data, visit)? |
| Strategic fit | Does it strengthen local discovery and the shop relationship? |
| Effort | Can one person ship a useful version this month? |

Priority = frequency × severity × fit ÷ effort. Then require one more thing: a written
statement of the behaviour change you expect. "Add a filter" is not a hypothesis;
"readers who filter for used books open a shop page 20% more often" is.

Suggested first bets from the current product data (not from fabricated feedback):

1. **Open-now and hours accuracy** — 2,204 shops have hours; the rest should say
   "unknown", not "closed". The hours theme is a trust problem before it is a feature.
2. **Saved lists and a shareable city guide** — the reason to return, and the artifact a
   reader sends to a friend.
3. **Used-book and staff-pick filters** — the vocabulary already exists in the product
   spec; validate it with readers before adding more tags.
4. **Event reminders** — the partnership hook and the push-notification reason.
5. **Claim/correction flow** — the highest-leverage "feature" because it fixes the data
   and creates the shop relationship.

## Cadence

| When | What |
| --- | --- |
| Weekly | Read new support mail and reviews; tag corrections for the data queue |
| Monthly | Run the report; pick the top three themes; interview five people |
| Quarterly | Compare the roadmap to the themes; kill what nobody asked for |
| After every release | Ask one question: "What would make this more useful?" |

## Privacy and publication

- Keep exports in `data/feedback/`, which is gitignored. Do not commit raw customer text.
- Delete raw exports after the analysis; keep the aggregate report, not the corpus.
- Do not put email addresses, names, author handles or user ids in the report.
- If you publish a quote, ask the author or use an anonymous paraphrase; link to the
  public post when one exists.
- The report itself is internal. A public "what we heard" post is a separate editorial
  decision.
- Follow the source platform's attribution rules and the shop's own wishes.
