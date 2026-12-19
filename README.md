# CineFlow

CineFlow is an iPhone-first Progressive Web App (PWA). The web client is in [`web/`](web/).

## Run locally

The app has no build step or runtime dependencies. From the repository root:

```sh
cd web
python3 -m http.server 8000
```

Open `http://localhost:8000` on the computer running the server. Use a valid TMDB API key in **Settings** to load real catalog data. No sample titles are presented as live metadata.

## Open on iPhone / install

PWA installation on iPhone requires an HTTPS origin. To publish with GitHub Pages:

1. Push the `web/` changes to `main` or run **Actions → Deploy static content to Pages → Run workflow**.
2. If GitHub Pages is not enabled, open **Settings → Pages** and set the source to **GitHub Actions**, then rerun the workflow.
3. After the deployment succeeds, open `https://oomrtoo.github.io/CineFlow/` in iPhone Safari.
4. Tap **Share → Add to Home Screen**.

For local development on an iPhone, the phone and computer can use the same Wi-Fi and the site can be opened at the computer's LAN address. iOS may restrict installation and offline/PWA features on a plain HTTP LAN address; use the HTTPS Pages site for the installable version.

## Metadata, local data, and playback

- CineFlow requests metadata from TMDB. Add a TMDB API key in Settings; it is stored in this browser's local storage and is sent only to TMDB when making API requests. A key embedded in a client-side app cannot be kept secret from the device user.
- Content details show the official YouTube trailer when TMDB lists one; trailer playback is embedded from YouTube.
- Content details also show TMDB's Turkey watch-provider listings, with a link to TMDB's official availability page. This is provider discovery, not in-app streaming.
- Favorites, watchlist, search history, and playback progress are stored locally in the browser. They do not sync between devices.
- CineFlow does not provide video sources. The player accepts HTTPS HLS (`.m3u8`) or MP4 URLs supplied by the user and intended for their authorized use; on a media playback error it tries the next entered source once. Short buffering does not trigger a source switch. Playback depends on Safari and the source's CORS/media configuration.
- Remote add-ons use the Stremio JSON manifest and `/stream/{movie|series}/{id}.json` contract. The client reads stream responses as data only; it never evaluates downloaded JavaScript or other code. TMDB IMDb IDs are used when available, with `tmdb:` IDs as fallback.
- Scraper repositories that list JavaScript files under `scrapers` are not Stremio manifests and are rejected; downloaded scraper code is never run by CineFlow.
- Browser add-on requests require the provider to allow CORS from the CineFlow Pages origin. Only direct HTTPS stream URLs without custom request headers are sent to Safari's media player; torrents, external pages, and header-dependent streams are not supported.
- The service worker caches the static app shell for offline startup; live catalog requests require a network connection.

## Tests

```sh
cd web
npm test
```

The tests use Node's built-in test runner; no package installation is required.
