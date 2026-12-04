import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyThemes,
  extractFeatureRequests,
  mergeFeedbackItems,
  normalizeFeedbackRecord,
  redditListingToFeedback,
  redditSearchUrl,
  scoreSentiment,
  summarizeFeedback,
} from "../scripts/lib/feedback.mjs";

test("scores positive and negative reviews, including negation and ratings", () => {
  assert.equal(scoreSentiment("I love this cozy bookstore, the staff are so friendly", 5).label, "positive");
  assert.equal(scoreSentiment("The staff were rude and the app crashed", 1).label, "negative");
  assert.ok(scoreSentiment("not good at all", null).score < 0);
  assert.ok(scoreSentiment("not bad, actually quite good", null).score > 0);
  assert.equal(scoreSentiment("It was fine", 5).label, "positive");
  assert.equal(scoreSentiment("It was fine", 1).label, "negative");
  assert.equal(scoreSentiment("It was fine", 3).label, "neutral");
  assert.equal(scoreSentiment("", null).score, 0);
});

test("classifies overlapping themes", () => {
  const themes = classifyThemes("I wish the app showed better hours and upcoming author events");
  const ids = themes.map((theme) => theme.id);
  assert.ok(ids.includes("app"));
  assert.ok(ids.includes("hours"));
  assert.ok(ids.includes("events"));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(classifyThemes("hello there"), []);
});

test("extracts feature requests without repeating them", () => {
  const requests = extractFeatureRequests(
    "I wish there was a filter for used books. Also please add offline mode. Please add offline mode.",
  );
  assert.equal(requests.length, 2);
  assert.match(requests[0], /filter for used books/i);
  assert.match(requests[1], /offline mode/i);
  assert.deepEqual(extractFeatureRequests("The shop was lovely."), []);
  assert.deepEqual(extractFeatureRequests("I wish"), []);
  assert.equal(
    extractFeatureRequests("I need a way to save shops. Also need a way to save shops.").length,
    1,
  );
  assert.equal(
    extractFeatureRequests("Would be great if you supported audiobooks and Libro.fm.")[0],
    "Would be great if you supported audiobooks and Libro.fm",
  );
});

test("normalises a Reddit post and keeps its permalink", () => {
  const record = normalizeFeedbackRecord({
    id: "abc",
    title: "Best indie bookstores in Seattle?",
    selftext: "I am visiting next week and would love a cozy shop with staff picks.",
    subreddit: "Seattle",
    permalink: "/r/Seattle/comments/abc/best_indie/",
    created_utc: 1_700_000_000,
    author: "reader",
  });
  assert.equal(record.source, "reddit:r/Seattle");
  assert.equal(record.url, "https://www.reddit.com/r/Seattle/comments/abc/best_indie/");
  assert.match(record.text, /staff picks/);
  assert.equal(record.date, "2023-11-14T22:13:20.000Z");
  assert.equal(normalizeFeedbackRecord({ title: "Too" }), null);
  assert.equal(normalizeFeedbackRecord({ title: "A real title", selftext: "[removed]" }), null);
});

test("maps a Reddit listing, skipping stickied and removed posts", () => {
  const listing = {
    data: {
      children: [
        {
          data: {
            name: "t3_1",
            title: "A cozy bookstore recommendation",
            selftext: "Staff picks were excellent and the cafe was lovely.",
            subreddit: "books",
            permalink: "/r/books/comments/1/a/",
            created_utc: 1_700_000_000,
            score: 12,
            num_comments: 3,
          },
        },
        {
          data: {
            name: "t3_2",
            title: "Mod post",
            selftext: "Read the rules.",
            subreddit: "books",
            permalink: "/r/books/comments/2/b/",
            stickied: true,
          },
        },
        {
          data: {
            name: "t3_3",
            title: "Removed post",
            selftext: "[removed]",
            subreddit: "books",
            permalink: "/r/books/comments/3/c/",
          },
        },
      ],
    },
  };
  const records = redditListingToFeedback(listing, { subreddit: "books", query: "cozy" });
  assert.equal(records.length, 1);
  assert.equal(records[0].engagement, 12);
  assert.equal(records[0].comments, 3);
  assert.equal(records[0].query, "cozy");
  assert.deepEqual(redditListingToFeedback({}, { subreddit: "books" }), []);
});

test("builds an encoded official Reddit search URL", () => {
  const url = redditSearchUrl({ subreddit: "books", query: "indie bookstore", limit: 250 });
  assert.match(url, /^https:\/\/oauth\.reddit\.com\/r\/books\/search\?/);
  assert.match(url, /q=indie\+bookstore/);
  assert.match(url, /restrict_sr=1/);
  assert.match(url, /limit=100/);
});

test("summarises themes, requests, sources, months and ratings", () => {
  const summary = summarizeFeedback([
    {
      source: "survey",
      id: "1",
      text: "I love the map but the hours are wrong and I wish there was a filter for used books.",
      rating: 3,
      date: "2026-11-02",
    },
    {
      source: "survey",
      id: "2",
      text: "Please add offline mode. The app crashed twice.",
      rating: 2,
      date: "2026-11-20",
    },
    {
      source: "email",
      id: "3",
      text: "The staff picks are excellent and the shop is cozy.",
      rating: 5,
      date: "2026-12-01",
    },
  ]);
  assert.equal(summary.total, 3);
  assert.equal(summary.sources.length, 2);
  assert.equal(summary.ratings.count, 3);
  assert.deepEqual(summary.byMonth.map((month) => month.month), ["2026-11", "2026-12"]);
  assert.ok(summary.themes.some((theme) => theme.id === "discovery"));
  assert.ok(summary.themes.some((theme) => theme.id === "hours"));
  assert.ok(summary.requests.some((request) => /filter for used books/i.test(request.request)));
  assert.ok(summary.requests.some((request) => /offline mode/i.test(request.request)));
  assert.equal(summary.positive + summary.neutral + summary.negative, 3);
});

test("merges feedback lists by source and id", () => {
  const merged = mergeFeedbackItems([
    [{ source: "a", id: "1", text: "one" }],
    [
      { source: "a", id: "1", text: "one" },
      { source: "b", id: "1", text: "two" },
    ],
  ]);
  assert.equal(merged.length, 2);
});
