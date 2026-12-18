import test from "node:test";
import assert from "node:assert/strict";
import {
  nextPlaybackSource,
  orderPlaybackSources,
  selectTrailer,
  sortMedia,
  supportedPlaybackURL,
  toggleCollection,
  validatePluginManifest
} from "../core.js";

test("validates only known JSON plugin adapters", () => {
  assert.deepEqual(
    validatePluginManifest({ id: "catalog.tmdb", name: "Catalog", version: "1.0", adapter: "metadata.tmdb", code: "ignored" }),
    { id: "catalog.tmdb", name: "Catalog", version: "1.0", adapter: "metadata.tmdb" }
  );
  assert.throws(() => validatePluginManifest({ id: "invalid id", name: "Catalog", version: "1", adapter: "metadata.tmdb" }));
  assert.equal(
    validatePluginManifest({ id: "community_izlelan:tv", name: "Catalog", version: "1", adapter: "metadata.tmdb" }).id,
    "community_izlelan:tv"
  );
  assert.throws(() => validatePluginManifest({ id: "bad/id", name: "Catalog", version: "1", adapter: "metadata.tmdb" }));
  assert.throws(() => validatePluginManifest({ id: `a${"b".repeat(128)}`, name: "Catalog", version: "1", adapter: "metadata.tmdb" }));
  assert.throws(() => validatePluginManifest({ id: "catalog", name: "Catalog", version: "1", adapter: "remote.javascript" }));
  assert.throws(() => validatePluginManifest({ id: "catalog", name: "", version: "1", adapter: "metadata.tmdb" }));
});

test("accepts only HTTPS direct HLS and MP4 playback URLs", () => {
  assert.equal(supportedPlaybackURL("https://media.example/film.m3u8?token=abc").hostname, "media.example");
  assert.equal(supportedPlaybackURL("https://media.example/film.MP4")?.pathname, "/film.MP4");
  assert.equal(supportedPlaybackURL("http://media.example/film.mp4"), null);
  assert.equal(supportedPlaybackURL("https://media.example/player"), null);
  assert.equal(supportedPlaybackURL("javascript:alert(1)"), null);
});

test("orders supported playback sources and advances once after failure", () => {
  const sources = orderPlaybackSources([
    { id: "low", url: "https://media.example/low.mp4", priority: 1 },
    { id: "high", url: "https://media.example/high.m3u8", priority: 10 },
    { id: "duplicate", url: "https://media.example/high.m3u8", priority: 5 },
    { id: "unsafe", url: "http://media.example/unsafe.mp4", priority: 100 }
  ]);
  assert.deepEqual(sources.map(source => source.id), ["high", "low"]);
  assert.equal(nextPlaybackSource(sources, "high")?.id, "low");
  assert.equal(nextPlaybackSource(sources, "low"), null);
  assert.equal(nextPlaybackSource(sources, "missing"), null);
});

test("toggles a library entry by media type and ID without mutating the input", () => {
  const initial = [{ id: 12, media_type: "movie", title: "Film" }];
  const sameIDDifferentKind = { id: 12, media_type: "tv", title: "Dizi" };
  const withShow = toggleCollection(initial, sameIDDifferentKind);
  assert.equal(initial.length, 1);
  assert.equal(withShow.length, 2);
  assert.equal(toggleCollection(withShow, sameIDDifferentKind).length, 1);
});

test("sorts by rating and release date without mutating the results", () => {
  const input = [
    { title: "Older", vote_average: 7, release_date: "2020-01-01" },
    { title: "Newer", vote_average: 9, release_date: "2024-01-01" }
  ];
  assert.deepEqual(sortMedia(input, "rating").map(item => item.title), ["Newer", "Older"]);
  assert.deepEqual(sortMedia(input, "newest").map(item => item.title), ["Newer", "Older"]);
  assert.equal(input[0].title, "Older");
});

test("chooses official YouTube trailers and rejects unsupported video entries", () => {
  const videos = [
    { site: "Vimeo", key: "abcdefghijk", type: "Trailer", official: true },
    { site: "YouTube", key: "abcdefghijk", type: "Clip", official: true },
    { site: "YouTube", key: "bad key", type: "Trailer", official: true },
    { site: "YouTube", key: "teaser12345", type: "Teaser", official: true },
    { site: "YouTube", key: "trailer1234", type: "Trailer", official: false },
    { site: "YouTube", key: "official123", type: "Trailer", official: true }
  ];
  assert.equal(selectTrailer(videos)?.key, "official123");
  assert.equal(selectTrailer([{ site: "Vimeo", key: "abcdefghijk", type: "Trailer" }]), null);
  assert.equal(selectTrailer(null), null);
});
