import test from "node:test";
import assert from "node:assert/strict";
import {
  nextPlaybackSource,
  orderPlaybackSources,
  selectWatchProviders,
  selectTrailer,
  sortMedia,
  supportedPlaybackURL,
  toggleCollection
} from "../core.js";
import {
  addonResourceURL,
  fetchAddonStreams,
  isAllowedAddonStream,
  normalizeManifestAddress,
  validateStremioManifest
} from "../addons.js";

test("validates a Stremio manifest and normalizes its resources and base URL", () => {
  const manifest = validateStremioManifest({
    id: "community_izlelan:tv",
    name: "Licensed Catalog",
    version: "1.2.0",
    types: ["movie", "series", "channel"],
    resources: ["catalog", { name: "stream", types: ["movie", "series"] }, "meta"],
    idPrefixes: ["tt", "tmdb:"],
    executable: "ignored"
  }, "https://addon.example/path/manifest.json?config=abc");
  assert.deepEqual(manifest.resources, ["catalog", "stream", "meta"]);
  assert.deepEqual(manifest.types, ["movie", "series"]);
  assert.deepEqual(manifest.idPrefixes, ["tt", "tmdb:"]);
  assert.equal(manifest.baseURL, "https://addon.example/path?config=abc");
  assert.equal(manifest.manifestURL, "https://addon.example/path/manifest.json?config=abc");
  assert.equal("executable" in manifest, false);
  assert.throws(() => validateStremioManifest({ id: "addon", name: "Bad", version: "1", resources: ["catalog"] }, "https://addon.example/manifest.json"));
  assert.throws(() => validateStremioManifest({ id: "bad/id", name: "Bad", version: "1", resources: ["stream"] }, "https://addon.example/manifest.json"));
  assert.throws(
    () => validateStremioManifest({ id: "scrapers", name: "Scrapers", version: "1", scrapers: [{ filename: "provider.js" }] }, "https://addon.example/manifest.json"),
    /indirilebilir scraper JavaScript'i/
  );
});

test("normalizes the manifest path and blocks unsafe plugin URLs", () => {
  assert.equal(normalizeManifestAddress("https://addon.example/addons/?token=x").href, "https://addon.example/addons/manifest.json?token=x");
  assert.throws(() => normalizeManifestAddress("http://addon.example/manifest.json"));
  assert.throws(() => normalizeManifestAddress("https://user:pass@addon.example/manifest.json"));
});

test("builds safe Stremio resource URLs with configured query preserved", () => {
  const addon = validateStremioManifest({
    id: "addon",
    name: "Catalog",
    version: "1",
    types: ["movie"],
    resources: ["stream"],
    idPrefixes: ["tt"]
  }, "https://addon.example/prefix/manifest.json?token=x");
  assert.equal(addonResourceURL(addon, "stream", "movie", "tt1234567").href,
    "https://addon.example/prefix/stream/movie/tt1234567.json?token=x");
  assert.throws(() => addonResourceURL(addon, "stream", "series", "tt1234567"));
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

test("selects Turkey watch providers and validates TMDB outbound links", () => {
  const selected = selectWatchProviders({
    results: {
      TR: {
        link: "https://www.themoviedb.org/movie/42/watch?locale=TR",
        flatrate: [
          { provider_id: 8, provider_name: "Stream Plus", logo_path: "/provider.png" },
          { provider_id: 9, provider_name: "Film House", logo_path: null }
        ],
        rent: [{ provider_id: 10, provider_name: "Kirala", logo_path: "/rent.png" }]
      },
      US: { flatrate: [{ provider_id: 11, provider_name: "US only" }] }
    }
  });
  assert.equal(selected.region, "TR");
  assert.equal(selected.providers.length, 3);
  assert.equal(selected.providers[0].typeLabel, "Abonelik");
  assert.equal(selected.providers[0].logo, "https://image.tmdb.org/t/p/w92/provider.png");
  assert.equal(selected.providers[2].typeLabel, "Kirala");
  assert.equal(selected.link, "https://www.themoviedb.org/movie/42/watch?locale=TR");
  assert.equal(selectWatchProviders({ results: { TR: { link: "https://attacker.example/" } } })?.link, null);
  assert.equal(selectWatchProviders({ results: {} }), null);
});

test("accepts only direct HTTPS add-on streams without custom headers", () => {
  assert.equal(isAllowedAddonStream({ url: "https://cdn.example/video.m3u8" }), true);
  assert.equal(isAllowedAddonStream({ url: "http://cdn.example/video.mp4" }), false);
  assert.equal(isAllowedAddonStream({ url: "https://cdn.example/video.mp4", headers: { Authorization: "token" } }), false);
  assert.equal(isAllowedAddonStream({ url: "https://cdn.example/watch", externalUrl: "https://other.example" }), false);
  assert.equal(isAllowedAddonStream({ url: "https://cdn.example/video.mp4", infoHash: "hash" }), false);
});

test("queries enabled compatible add-ons and filters unsupported source types", async () => {
  const requests = [];
  const addon = validateStremioManifest({
    id: "licensed.addon",
    name: "Licensed",
    version: "1",
    types: ["movie"],
    resources: ["stream"],
    idPrefixes: ["tt"]
  }, "https://addon.example/manifest.json?token=x");
  const result = await fetchAddonStreams(
    [addon, { ...addon, id: "disabled", enabled: false }],
    { id: 8, media_type: "movie", external_ids: { imdb_id: "tt1234567" } },
    null,
    async url => {
      requests.push(url.href);
      return new Response(JSON.stringify({
          streams: [
            { name: "Direct", url: "https://cdn.example/film.m3u8" },
            { name: "Torrent", url: "https://cdn.example/film.mp4", infoHash: "hash" }
          ]
        }), { headers: { "content-type": "application/json" } });
    }
  );
  assert.equal(result.asked, 1);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].addonName, "Licensed");
  assert.equal(requests[0], "https://addon.example/stream/movie/tt1234567.json?token=x");
});
