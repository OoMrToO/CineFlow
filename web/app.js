import { fetchAddonStreams, loadStremioManifest } from "./addons.js";
import {
  nextPlaybackSource,
  orderPlaybackSources,
  selectWatchProviders,
  selectTrailer,
  sortMedia,
  supportedPlaybackURL,
  toggleCollection
} from "./core.js";

const TMDB = "https://api.themoviedb.org/3";
const IMAGE = "https://image.tmdb.org/t/p/";
const KEY_API = "cineflow.tmdb-key";
const KEY_LIBRARY = "cineflow.library";
const KEY_HISTORY = "cineflow.search-history";
const KEY_PLUGINS = "cineflow.plugins";
const app = document.querySelector("#app");
const modalRoot = document.querySelector("#modal-root");
const toast = document.querySelector("#toast");

const state = {
  tab: "home",
  libraryFilter: "favorites",
  search: { query: "", kind: "all", year: "", sort: "relevance", results: [], loading: false, error: "" },
  home: { trending: [], movies: [], shows: [], loading: false, error: "" },
  detail: null,
  availableStreams: [],
  requestID: 0,
  searchTimer: null
};

function readJSON(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    showToast("Bu cihazda yerel alan dolu. Bazı değişiklikler kaydedilemedi.");
  }
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function mediaKind(item) {
  return item.media_type === "tv" || item.kind === "tv" || item.first_air_date ? "tv" : "movie";
}

function normalized(item, kind = mediaKind(item)) {
  return {
    id: Number(item.id),
    title: item.title || item.name || "İsimsiz içerik",
    overview: item.overview || "",
    poster_path: item.poster_path || null,
    backdrop_path: item.backdrop_path || null,
    release_date: item.release_date || item.first_air_date || "",
    vote_average: Number(item.vote_average) || 0,
    genre_ids: Array.isArray(item.genre_ids) ? item.genre_ids : [],
    media_type: kind
  };
}

function mediaKey(item) {
  return `${mediaKind(item)}:${Number(item.id)}`;
}

function posterURL(path, size = "w342") {
  return path ? `${IMAGE}${size}${path}` : "";
}

function localState() {
  const saved = readJSON(KEY_LIBRARY, { favorites: [], watchlist: [], history: [] });
  return {
    favorites: Array.isArray(saved.favorites) ? saved.favorites : [],
    watchlist: Array.isArray(saved.watchlist) ? saved.watchlist : [],
    history: Array.isArray(saved.history) ? saved.history : []
  };
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("is-visible"), 2600);
}

function emptyState(title, message, icon = "✳") {
  return `<div class="empty-state"><div class="empty-icon" aria-hidden="true">${escapeHTML(icon)}</div><h2>${escapeHTML(title)}</h2><p>${escapeHTML(message)}</p></div>`;
}

function posterCard(item) {
  const kind = mediaKind(item);
  const title = escapeHTML(item.title || item.name || "İsimsiz içerik");
  const date = item.release_date || item.first_air_date || "";
  const year = /^\d{4}/.test(date) ? date.slice(0, 4) : kind === "tv" ? "Dizi" : "Film";
  const rating = Number(item.vote_average) > 0 ? ` · ★ ${Number(item.vote_average).toFixed(1)}` : "";
  const image = posterURL(item.poster_path);
  const poster = image
    ? `<img class="poster-image" src="${escapeHTML(image)}" alt="${title} afişi" loading="lazy">`
    : `<span class="poster-image poster-placeholder" aria-hidden="true">✦</span>`;
  return `<button class="poster-card" data-action="detail" data-id="${Number(item.id)}" data-kind="${kind}" aria-label="${title} detayları">
    ${poster}<span class="poster-title">${title}</span><span class="poster-meta">${year}${rating}</span>
  </button>`;
}

function shelf(title, items, action = "") {
  if (!items?.length) return "";
  return `<section class="shelf"><div class="shelf-heading"><h2>${escapeHTML(title)}</h2>${action ? `<span>${escapeHTML(action)}</span>` : ""}</div>
    <div class="poster-row">${items.map(posterCard).join("")}</div></section>`;
}

async function tmdb(path, parameters = {}, signal) {
  const apiKey = localStorage.getItem(KEY_API)?.trim();
  if (!apiKey) throw new Error("Önce Ayarlar'dan TMDB API anahtarını ekleyin.");
  const url = new URL(`${TMDB}/${path.replace(/^\/+/, "")}`);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("language", "tr-TR");
  for (const [key, value] of Object.entries(parameters)) {
    if (value !== "" && value !== null && value !== undefined) url.searchParams.set(key, value);
  }
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) {
    if (response.status === 401) throw new Error("TMDB anahtarı geçersiz. Ayarlar'dan kontrol edin.");
    if (response.status === 429) throw new Error("Çok fazla istek gönderildi. Biraz sonra yeniden deneyin.");
    throw new Error(`İçerik servisi isteği başarısız oldu (HTTP ${response.status}).`);
  }
  return response.json();
}

function welcome() {
  return `<section class="welcome-state"><div class="welcome-orb"></div><p class="eyebrow">KENDİ SİNEMA SEÇKİN</p>
    <h1>Bu akşam<br><em>ne izlesek?</em></h1>
    <p class="welcome-copy">Gerçek film ve dizi kataloğunu keşfetmek için TMDB API anahtarını ekle. Anahtar bu tarayıcıda saklanır; CineFlow sunucusuna gönderilmez.</p>
    <button class="button button-primary" data-action="open-settings">Kurulumu tamamla <span aria-hidden="true">↗</span></button></section>`;
}

async function loadHome() {
  if (!localStorage.getItem(KEY_API)) {
    app.innerHTML = welcome();
    return;
  }
  if (state.home.loading) return;
  state.home.loading = true;
  state.home.error = "";
  app.innerHTML = `<div class="loading"><span class="spinner"></span> Katalog yükleniyor…</div>`;
  try {
    const [trending, movies, shows] = await Promise.all([
      tmdb("trending/all/week"),
      tmdb("movie/popular"),
      tmdb("tv/popular")
    ]);
    state.home.trending = (trending.results || []).filter(item => item.media_type !== "person").map(item => normalized(item));
    state.home.movies = (movies.results || []).map(item => normalized(item, "movie"));
    state.home.shows = (shows.results || []).map(item => normalized(item, "tv"));
    renderHome();
  } catch (error) {
    state.home.error = error.message || "Katalog yüklenemedi.";
    app.innerHTML = `${emptyState("Katalog yüklenemedi", state.home.error, "↻")}<div class="empty-state"><button class="button button-secondary" data-action="retry-home">Yeniden dene</button></div>`;
  } finally {
    state.home.loading = false;
  }
}

function renderHome() {
  const featured = state.home.trending[0];
  const hero = featured ? `<section class="hero">
      ${featured.backdrop_path ? `<img class="hero-image" src="${escapeHTML(posterURL(featured.backdrop_path, "w1280"))}" alt="" fetchpriority="high">` : ""}
      <div class="hero-shade"></div><div class="hero-content">
        <span class="hero-label">BU HAFTANIN SEÇKİSİ</span><h1>${escapeHTML(featured.title)}</h1>
        <div class="hero-meta"><span>${mediaKind(featured) === "tv" ? "Dizi" : "Film"}</span>${featured.release_date ? `<span>${escapeHTML(featured.release_date.slice(0, 4))}</span>` : ""}${featured.vote_average ? `<span class="rating">★ ${featured.vote_average.toFixed(1)}</span>` : ""}</div>
        <p class="hero-overview">${escapeHTML(featured.overview)}</p><div class="hero-actions"><button class="button button-primary" data-action="detail" data-id="${featured.id}" data-kind="${mediaKind(featured)}">Keşfet <span aria-hidden="true">↗</span></button><button class="button button-secondary" data-action="toggle-library" data-list="watchlist" data-id="${featured.id}" data-kind="${mediaKind(featured)}">＋ Listeme ekle</button></div>
      </div></section>` : "";
  app.innerHTML = `${hero}<div class="page-heading"><p class="eyebrow">YENİDEN KEŞFET</p><h1>Hikâyene iyi bak.</h1></div>
    ${shelf("Haftanın trendleri", state.home.trending)}
    ${shelf("Popüler filmler", state.home.movies)}
    ${shelf("Popüler diziler", state.home.shows)}
    ${state.home.error ? `<p class="error-text">${escapeHTML(state.home.error)}</p>` : ""}`;
}

function renderSearch() {
  const value = state.search;
  const history = readJSON(KEY_HISTORY, []);
  const controls = `<div class="search-panel"><label class="search-field">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg>
      <input id="search-query" type="search" placeholder="Film veya dizi ara" value="${escapeHTML(value.query)}" autocomplete="off" aria-label="Film veya dizi ara">
    </label><div class="filter-row">
      <select id="search-kind" aria-label="İçerik türü"><option value="all" ${value.kind === "all" ? "selected" : ""}>Tümü</option><option value="movie" ${value.kind === "movie" ? "selected" : ""}>Film</option><option value="tv" ${value.kind === "tv" ? "selected" : ""}>Dizi</option></select>
      <input id="search-year" inputmode="numeric" maxlength="4" placeholder="Yıl" value="${escapeHTML(value.year)}" aria-label="Yayın yılı">
      <select id="search-sort" aria-label="Sonuçları sırala"><option value="relevance" ${value.sort === "relevance" ? "selected" : ""}>Önerilen</option><option value="rating" ${value.sort === "rating" ? "selected" : ""}>Puan</option><option value="newest" ${value.sort === "newest" ? "selected" : ""}>En yeni</option></select>
    </div></div>`;
  let content = "";
  if (value.loading) content = `<div class="loading"><span class="spinner"></span> Aranıyor…</div>`;
  else if (value.error) content = emptyState("Arama başarısız", value.error, "!");
  else if (value.query.trim() && value.results.length === 0) content = emptyState("Sonuç bulunamadı", "Farklı bir ad, tür veya yıl deneyebilirsin.", "⌕");
  else if (value.results.length) content = `<div class="results-grid">${sortResults(value.results, value.sort).map(posterCard).join("")}</div>`;
  else if (history.length) content = `<div class="page-heading"><h1>Son aramalar</h1></div><div class="library-tabs">${history.map(term => `<button class="chip" data-action="repeat-search" data-query="${escapeHTML(term)}">${escapeHTML(term)}</button>`).join("")}<button class="chip" data-action="clear-history">Temizle</button></div>`;
  else content = emptyState("Aramaya başla", "Film ve dizi adlarını yazarak kataloğu keşfet.", "⌕");
  app.innerHTML = controls + content;
  const input = document.querySelector("#search-query");
  if (value.query) {
    input.focus({ preventScroll: true });
    input.setSelectionRange(value.query.length, value.query.length);
  }
}

function sortResults(results, sort) {
  return sortMedia(results, sort);
}

async function runSearch() {
  const query = state.search.query.trim();
  const token = ++state.requestID;
  if (!query) {
    state.search.results = [];
    state.search.error = "";
    state.search.loading = false;
    renderSearch();
    return;
  }
  if (!localStorage.getItem(KEY_API)) {
    state.search.error = "Ayarlar'dan TMDB API anahtarını ekleyin.";
    state.search.loading = false;
    renderSearch();
    return;
  }
  state.search.loading = true;
  state.search.error = "";
  renderSearch();
  try {
    await new Promise(resolve => setTimeout(resolve, 320));
    if (token !== state.requestID) return;
    const { kind, year } = state.search;
    const path = kind === "all" ? "search/multi" : `search/${kind}`;
    const params = { query, include_adult: "false" };
    if (year && /^\d{4}$/.test(year)) params[kind === "tv" ? "first_air_date_year" : "year"] = year;
    const page = await tmdb(path, params);
    if (token !== state.requestID) return;
    state.search.results = (page.results || [])
      .filter(item => item.media_type !== "person")
      .map(item => normalized(item, kind === "all" ? mediaKind(item) : kind));
    state.search.loading = false;
    rememberSearch(query);
    renderSearch();
  } catch (error) {
    if (token !== state.requestID) return;
    state.search.error = error.message || "Arama yapılamadı.";
    state.search.loading = false;
    renderSearch();
  }
}

function rememberSearch(query) {
  const history = readJSON(KEY_HISTORY, []).filter(term => term.toLowerCase() !== query.toLowerCase());
  writeJSON(KEY_HISTORY, [query, ...history].slice(0, 8));
}

function renderLibrary() {
  const store = localState();
  const visible = store[state.libraryFilter] || [];
  const labels = { favorites: "Favoriler", watchlist: "İzleme listesi", history: "İzleme geçmişi" };
  const filters = `<div class="library-tabs">${Object.entries(labels).map(([id, label]) => `<button class="chip ${state.libraryFilter === id ? "is-active" : ""}" data-action="library-filter" data-filter="${id}">${label}</button>`).join("")}</div>`;
  let items = visible;
  if (state.libraryFilter === "history") {
    const continuing = visible.filter(item => item.position > 0 && item.duration > item.position + 30);
    const first = continuing[0];
    const continueCard = first ? `<button class="continue-card" data-action="detail" data-id="${first.id}" data-kind="${first.media_type}" aria-label="${escapeHTML(first.title)} detaylarını aç">
      ${first.poster_path ? `<img src="${escapeHTML(posterURL(first.poster_path))}" alt="">` : `<span class="poster-image poster-placeholder">✦</span>`}
      <span class="continue-info"><small>İZLEMEYE DEVAM ET</small><strong>${escapeHTML(first.title)}</strong><span class="progress-track"><span style="width:${Math.min(100, Math.round(first.position / first.duration * 100))}%"></span></span></span></button>` : "";
    items = visible;
    app.innerHTML = `<div class="page-heading"><p class="eyebrow">SANA AİT</p><h1>Kütüphanem</h1></div>${filters}${continueCard}${items.length ? `<div class="results-grid">${items.map(posterCard).join("")}</div>` : emptyState("Henüz izleme geçmişi yok", "Oynattığın içerikler burada görünür.", "◷")}`;
    return;
  }
  app.innerHTML = `<div class="page-heading"><p class="eyebrow">SANA AİT</p><h1>Kütüphanem</h1></div>${filters}${items.length ? `<div class="results-grid">${items.map(posterCard).join("")}</div>` : emptyState(state.libraryFilter === "favorites" ? "Henüz favori yok" : "Listen şimdilik boş", "İçerik detaylarından favorilerine veya izleme listene ekleyebilirsin.", state.libraryFilter === "favorites" ? "♡" : "＋")}`;
}

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll(".nav-item").forEach(button => {
    const active = button.dataset.tab === tab;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (tab === "home") loadHome();
  else if (tab === "search") renderSearch();
  else renderLibrary();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function openDetail(id, kind) {
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="backdrop-close"><section class="modal" role="dialog" aria-modal="true" aria-label="İçerik detayları"><div class="loading"><span class="spinner"></span> Detaylar yükleniyor…</div></section></div>`;
  try {
    const detail = await tmdb(`${kind}/${id}`, { append_to_response: "credits,recommendations,similar,videos,external_ids" });
    detail.media_type = kind;
    detail.watchProvidersStatus = "loading";
    state.detail = detail;
    renderDetail(detail);
    try {
      const providerData = await tmdb(`${kind}/${id}/watch/providers`);
      detail.watchProviders = selectWatchProviders(providerData, "TR");
      detail.watchProvidersStatus = "loaded";
    } catch {
      detail.watchProviders = null;
      detail.watchProvidersStatus = "unavailable";
    }
    if (state.detail === detail) renderDetail(detail);
  } catch (error) {
    modalRoot.innerHTML = `<div class="modal-backdrop" data-action="backdrop-close"><section class="modal modal-form" role="dialog" aria-modal="true"><button class="modal-close" data-action="close-modal" aria-label="Kapat">×</button><h2>Detaylar alınamadı</h2><p>${escapeHTML(error.message)}</p></section></div>`;
  }
}

function renderDetail(item) {
  const kind = mediaKind(item);
  const store = localState();
  const key = mediaKey(item);
  const favorite = store.favorites.some(saved => mediaKey(saved) === key);
  const watchlist = store.watchlist.some(saved => mediaKey(saved) === key);
  const date = item.release_date || item.first_air_date || "";
  const year = date.slice(0, 4);
  const genres = (item.genres || []).map(genre => genre.name).join(" · ");
  const poster = posterURL(item.poster_path);
  const backdrop = posterURL(item.backdrop_path || item.poster_path, "w1280");
  const credits = item.credits || {};
  const cast = (credits.cast || []).slice(0, 12);
  const director = (credits.crew || []).find(person => person.job === "Director")?.name;
  const duration = kind === "movie" && item.runtime ? `${item.runtime} dk` : "";
  const seasons = kind === "tv" && item.number_of_seasons ? `${item.number_of_seasons} sezon` : "";
  const recommendations = item.recommendations?.results || item.similar?.results || [];
  const trailer = selectTrailer(item.videos?.results);
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="backdrop-close"><section class="modal" role="dialog" aria-modal="true" aria-label="${escapeHTML(item.title || item.name)} detayları">
    <button class="modal-close" data-action="close-modal" aria-label="Kapat">×</button>
    ${backdrop ? `<img class="detail-backdrop" src="${escapeHTML(backdrop)}" alt="">` : `<div class="detail-backdrop"></div>`}<div class="detail-shade"></div>
    <div class="detail-content">${poster ? `<img class="detail-poster" src="${escapeHTML(poster)}" alt="${escapeHTML(item.title || item.name)} afişi">` : ""}
      <h2 class="detail-title">${escapeHTML(item.title || item.name)}</h2><div class="detail-meta"><span>${kind === "tv" ? "Dizi" : "Film"}</span>${year ? `<span>${escapeHTML(year)}</span>` : ""}${duration ? `<span>${duration}</span>` : ""}${seasons ? `<span>${seasons}</span>` : ""}${item.vote_average ? `<span class="rating">★ ${Number(item.vote_average).toFixed(1)}</span>` : ""}</div>
      ${genres ? `<p class="detail-genres">${escapeHTML(genres)}</p>` : ""}
      <div class="detail-actions"><button class="button button-primary" data-action="open-player" data-id="${item.id}" data-kind="${kind}">▶ Oynat</button>${trailer ? `<button class="button button-secondary" data-action="open-trailer" data-key="${escapeHTML(trailer.key)}">▷ Fragman</button>` : ""}<button class="button button-secondary" data-action="toggle-library" data-list="favorites" data-id="${item.id}" data-kind="${kind}">${favorite ? "♥ Favori" : "♡ Favori"}</button><button class="button button-secondary" data-action="toggle-library" data-list="watchlist" data-id="${item.id}" data-kind="${kind}">${watchlist ? "✓ Listemde" : "＋ İzleme listesi"}</button></div>
      ${director ? `<p class="detail-meta">Yönetmen: ${escapeHTML(director)}</p>` : ""}
      <p class="detail-description">${escapeHTML(item.overview || "Bu içerik için açıklama sağlanmamış.")}</p>
      ${watchProviderSection(item)}
      ${cast.length ? `<section class="detail-section"><h3>Oyuncular</h3><div class="cast-row">${cast.map(person => `<div class="cast-person">${person.profile_path ? `<img src="${escapeHTML(posterURL(person.profile_path, "w185"))}" alt="">` : `<span class="cast-placeholder"></span>`}<strong>${escapeHTML(person.name)}</strong><small>${escapeHTML(person.character || "")}</small></div>`).join("")}</div></section>` : ""}
      ${kind === "tv" ? seasonSummary(item) : ""}
      ${recommendations.length ? `<section class="detail-section"><h3>Benzer içerikler</h3><div class="poster-row">${recommendations.slice(0, 10).map(posterCard).join("")}</div></section>` : ""}
    </div></section></div>`;
}

function watchProviderSection(item) {
  if (item.watchProvidersStatus === "loading") {
    return `<section class="detail-section"><h3>Nerede izlenir? · Türkiye</h3><p class="detail-meta">Sağlayıcılar yükleniyor…</p></section>`;
  }
  if (item.watchProvidersStatus !== "loaded") return "";
  const providers = item.watchProviders?.providers || [];
  if (!providers.length) {
    return `<section class="detail-section"><h3>Nerede izlenir? · Türkiye</h3><p class="detail-meta">Türkiye için izleme sağlayıcısı bilgisi bulunamadı.</p></section>`;
  }
  const groups = [...new Set(providers.map(provider => provider.type))].map(type => {
    const entries = providers.filter(provider => provider.type === type);
    const label = entries[0]?.typeLabel || "İzle";
    return `<div class="provider-group"><h4>${escapeHTML(label)}</h4><div class="provider-row">${entries.map(provider => `<span class="provider-card">${provider.logo ? `<img src="${escapeHTML(provider.logo)}" alt="">` : ""}<span>${escapeHTML(provider.name)}</span></span>`).join("")}</div></div>`;
  }).join("");
  const link = item.watchProviders.link;
  return `<section class="detail-section"><h3>Nerede izlenir? · Türkiye</h3>${groups}${link ? `<a class="button button-secondary provider-link" href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer">TMDB’de izleme seçenekleri <span aria-hidden="true">↗</span></a>` : ""}<p class="detail-meta">Sağlayıcı uygunluğu bölgeye ve aboneliğe göre değişebilir.</p></section>`;
}

function openTrailer(key, title) {
  if (!/^[\w-]{11}$/.test(key || "")) {
    showToast("Geçerli YouTube fragmanı bulunamadı.");
    return;
  }
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="backdrop-close"><section class="modal trailer-modal" role="dialog" aria-modal="true" aria-label="${escapeHTML(title)} fragmanı"><button class="modal-close" data-action="close-modal" aria-label="Kapat">×</button><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1&rel=0" title="${escapeHTML(title)} — fragman" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></section></div>`;
}

function seasonSummary(item) {
  const seasons = (item.seasons || []).filter(season => season.season_number > 0);
  if (!seasons.length) return "";
  return `<section class="detail-section"><h3>Sezonlar</h3>${seasons.map(season => `<p class="detail-meta">${escapeHTML(season.name)} · ${season.episode_count || 0} bölüm${season.overview ? ` — ${escapeHTML(season.overview)}` : ""}</p>`).join("")}</section>`;
}

function toggleLibrary(list, item) {
  const store = localState();
  const key = mediaKey(item);
  const index = store[list].findIndex(saved => mediaKey(saved) === key);
  store[list] = toggleCollection(store[list], { ...normalized(item), position: 0, duration: 0, updatedAt: Date.now() });
  writeJSON(KEY_LIBRARY, store);
  showToast(index >= 0 ? "Listeden kaldırıldı." : "Kütüphanene eklendi.");
  if (state.tab === "library") renderLibrary();
  if (state.detail) renderDetail(state.detail);
}

function openSettings() {
  const plugins = readJSON(KEY_PLUGINS, []);
  const keyIsSet = Boolean(localStorage.getItem(KEY_API));
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="backdrop-close"><section class="modal" role="dialog" aria-modal="true" aria-label="Ayarlar"><button class="modal-close" data-action="close-modal" aria-label="Kapat">×</button>
    <div class="modal-form"><p class="eyebrow">CINEFLOW AYARLARI</p><h2>Bağlantılarını yönet</h2>
      <form id="api-key-form"><label class="form-label" for="tmdb-key">TMDB API anahtarı ${keyIsSet ? "· kayıtlı" : ""}</label><input id="tmdb-key" class="text-input" type="password" autocomplete="off" placeholder="TMDB v3 API key" value="${escapeHTML(localStorage.getItem(KEY_API) || "")}"><p>API anahtarı bu cihazın tarayıcı depolamasında tutulur; CineFlow sunucusuna gönderilmez. Herkese açık PWA'larda anahtarlar istemci tarafında tamamen gizli tutulamaz.</p><button class="button button-primary" type="submit">Anahtarı doğrula ve kaydet</button><button class="button button-quiet" type="button" data-action="clear-api-key">Anahtarı kaldır</button></form>
      <section class="detail-section"><h3>Stremio uyumlu eklentiler</h3><p>JSON manifestleri ve doğrudan stream kaynakları kullanılır; eklentiden indirilen kod çalıştırılmaz. Eklenti sunucusu tarayıcı erişimi için CORS izni vermelidir. Yalnızca yetkili kaynakları ekleyin.</p>
        <form id="plugin-form"><label class="form-label" for="plugin-url">Manifest HTTPS URL'si</label><input id="plugin-url" class="text-input" type="url" placeholder="https://ornek.org/cineflow.json" required><button class="button button-secondary" type="submit">Manifesti doğrula ve ekle</button><p id="plugin-error" class="error-text" role="alert" hidden></p></form>
        ${plugins.length ? plugins.map(plugin => `<div class="plugin-card"><strong>${escapeHTML(plugin.name)} · v${escapeHTML(plugin.version)}</strong><small>${escapeHTML(plugin.id)} · ${escapeHTML(Array.isArray(plugin.resources) ? plugin.resources.join(", ") : "eski manifest biçimi")}</small><div class="plugin-controls"><label><input type="checkbox" data-plugin-toggle="${escapeHTML(plugin.id)}" ${plugin.enabled ? "checked" : ""}> Etkin</label><button data-action="remove-plugin" data-id="${escapeHTML(plugin.id)}">Kaldır</button></div></div>`).join("") : `<p>Henüz eklenti eklenmedi.</p>`}
      </section></div></section></div>`;
}

async function installPlugin(address) {
  const manifest = await loadStremioManifest(address);
  const plugins = readJSON(KEY_PLUGINS, []);
  if (plugins.length >= 20) throw new Error("En fazla 20 eklenti yüklenebilir.");
  if (plugins.some(plugin => plugin.id === manifest.id || plugin.manifestURL === manifest.manifestURL)) {
    throw new Error("Bu eklenti zaten kayıtlı.");
  }
  plugins.push(manifest);
  writeJSON(KEY_PLUGINS, plugins);
  return manifest;
}

function openSourcePicker(item) {
  const isSeries = mediaKind(item) === "tv";
  const seasons = (item.seasons || []).filter(season => season.season_number > 0);
  const defaultSeason = seasons[0]?.season_number || 1;
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="backdrop-close"><section class="modal modal-form source-picker" role="dialog" aria-modal="true" aria-label="Yayın kaynakları"><button class="modal-close" data-action="close-modal" aria-label="Kapat">×</button>
    <p class="eyebrow">CINEFLOW KAYNAKLARI</p><h2>${escapeHTML(item.title || item.name || "İçerik")}</h2>
    ${isSeries ? `<div class="episode-fields"><label class="form-label" for="episode-season">Sezon</label><select class="text-input" id="episode-season">${seasons.length ? seasons.map(season => `<option value="${season.season_number}" ${season.season_number === defaultSeason ? "selected" : ""}>${escapeHTML(season.name || `Sezon ${season.season_number}`)}</option>`).join("") : `<option value="1">Sezon 1</option>`}</select><label class="form-label" for="episode-number">Bölüm numarası</label><input class="text-input" id="episode-number" type="number" min="1" max="500" value="1"></div><button class="button button-primary" data-action="search-addon-sources">Bölüm kaynaklarını ara</button>` : `<div id="source-results" class="source-results"><div class="loading"><span class="spinner"></span> Eklentiler aranıyor…</div></div>`}
    ${isSeries ? `<div id="source-results" class="source-results"><p class="detail-meta">Bir bölüm seçip kaynakları ara.</p></div>` : ""}
    <button class="button button-secondary manual-source-button" data-action="manual-stream">Yetkili URL'yi elle gir</button>
  </section></div>`;
  if (!isSeries) searchAddonSources(item, null);
}

async function searchAddonSources(item, episode) {
  const target = document.querySelector("#source-results");
  if (!target) return;
  state.availableStreams = [];
  target.innerHTML = `<div class="loading"><span class="spinner"></span> Kaynaklar aranıyor…</div>`;
  try {
    const result = await fetchAddonStreams(readJSON(KEY_PLUGINS, []), item, episode);
    state.availableStreams = result.sources;
    if (result.sources.length) {
      target.innerHTML = `<h3>${result.sources.length} kaynak bulundu</h3>${result.sources.map((source, index) => `<button class="source-result" data-action="play-addon-source" data-source-index="${index}"><span class="source-result-main"><strong>${escapeHTML(source.title)}</strong><small>${escapeHTML(source.addonName)}${source.description ? ` · ${escapeHTML(source.description)}` : ""}</small></span><span aria-hidden="true">▶</span></button>`).join("")}${result.errors.length ? `<p class="error-text">${escapeHTML(result.errors.join(" · "))}</p>` : ""}`;
    } else {
      const emptyMessage = result.asked
        ? "Etkin eklentiler bu içerik için oynatılabilir HTTPS kaynağı döndürmedi."
        : "Etkin stream eklentisi yok. Ayarlar'dan Stremio uyumlu bir manifest ekleyin.";
      target.innerHTML = `${emptyState("Kaynak bulunamadı", emptyMessage, "⌕")}${result.errors.length ? `<p class="error-text">${escapeHTML(result.errors.join(" · "))}</p>` : ""}<button class="button button-secondary" data-action="open-settings">Eklenti ayarları</button>`;
    }
  } catch (error) {
    target.innerHTML = `${emptyState("Kaynak araması başarısız", error.message || "Eklentiler yanıt vermedi.", "!")}`;
  }
}

function openPlayer(item) {
  modalRoot.innerHTML = `<div class="modal-backdrop"><section class="modal modal-form" role="dialog" aria-modal="true"><button class="modal-close" data-action="close-modal" aria-label="Kapat">×</button><h2>Yetkili yayın adresleri</h2><p>Yalnızca oynatma hakkına sahip olduğunuz HTTPS HLS veya MP4 adreslerini girin.</p><form id="player-form"><label class="form-label" for="stream-urls">HLS (.m3u8) veya MP4 URL'leri</label><textarea id="stream-urls" name="stream-urls" class="text-input" rows="4" placeholder="https://.../film.m3u8&#10;https://.../film.mp4" required></textarea><button class="button button-primary" type="submit">▶ Oynat</button></form></section></div>`;
  const form = document.querySelector("#player-form");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const addresses = String(new FormData(form).get("stream-urls") || "")
      .split(/\r?\n/)
      .map(value => value.trim())
      .filter(Boolean);
    if (!addresses.length || addresses.some(address => !supportedPlaybackURL(address))) {
      showToast("Her satıra geçerli bir HTTPS .m3u8 veya .mp4 adresi girin.");
      return;
    }
    startPlayer(item, orderPlaybackSources(addresses.map((url, index) => ({
      id: `manual:${index}`,
      url,
      priority: addresses.length - index,
      title: "Elle eklenen kaynak"
    }))));
  });
}

function startPlayer(item, sources, selectedIndex = 0) {
  const initial = sources[selectedIndex];
  if (!initial) {
    showToast("Oynatılabilir kaynak bulunamadı.");
    return;
  }
  const orderedSources = [initial, ...sources.filter((_, index) => index !== selectedIndex)];
  const video = document.createElement("video");
  video.controls = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute("aria-label", item.title || item.name || "Video oynatıcı");
  let lastProgressSaved = 0;
  const persistProgress = () => {
    lastProgressSaved = Date.now();
    saveProgress(item, video.currentTime, video.duration);
  };
  video.addEventListener("timeupdate", () => {
    if (Date.now() - lastProgressSaved >= 5000) persistProgress();
  }, { passive: true });
  video.addEventListener("pause", persistProgress);
  video.addEventListener("ended", persistProgress);
  modalRoot.innerHTML = `<div class="modal-backdrop"><section class="modal player-modal" role="dialog" aria-modal="true" aria-label="Video oynatıcı"><button class="modal-close" data-action="close-player" aria-label="Oynatıcıyı kapat">×</button><div class="player-note">Altyazı ve ses seçenekleri, kaynak destekliyorsa oynatıcı menüsünde görünür.</div></section></div>`;
  modalRoot.querySelector(".player-modal").prepend(video);
  const saved = localState().history.find(value => mediaKey(value) === mediaKey(item));
  let activeSource = null;
  let lastKnownPosition = saved?.position || 0;
  let failedSources = 0;
  const startSource = source => {
    activeSource = source;
    video.src = source.url;
    video.load();
    video.addEventListener("loadedmetadata", () => {
      if (activeSource?.id !== source.id) return;
      if (lastKnownPosition > 0 && Number.isFinite(video.duration)) {
        video.currentTime = Math.min(lastKnownPosition, Math.max(0, video.duration - 5));
      }
      video.play().catch(() => showToast("Oynatmayı başlatmak için videoya dokunun."));
    }, { once: true });
  };
  video.addEventListener("error", () => {
    if (!activeSource || failedSources >= orderedSources.length - 1) {
      showToast("Tüm eklenen kaynaklar başarısız oldu. URL'leri ve bağlantıyı kontrol edin.");
      return;
    }
    lastKnownPosition = video.currentTime || lastKnownPosition;
    failedSources++;
    const next = nextPlaybackSource(orderedSources, activeSource.id);
    if (next) {
      showToast("Kaynak açılamadı; sıradaki deneniyor.");
      startSource(next);
    } else {
      showToast("Başka kullanılabilir kaynak bulunamadı.");
    }
  });
  startSource(initial);
}

function saveProgress(item, position, duration) {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return;
  const store = localState();
  const key = mediaKey(item);
  const index = store.history.findIndex(saved => mediaKey(saved) === key);
  const entry = { ...normalized(item), position, duration, updatedAt: Date.now() };
  if (index >= 0) store.history.splice(index, 1);
  store.history.unshift(entry);
  store.history = store.history.slice(0, 100);
  writeJSON(KEY_LIBRARY, store);
}

document.addEventListener("click", event => {
  const tab = event.target.closest("[data-tab]");
  if (tab) { setTab(tab.dataset.tab); return; }
  const control = event.target.closest("[data-action]");
  if (!control) return;
  const { action } = control.dataset;
  if (action === "open-settings") openSettings();
  else if (action === "open-search") { setTab("search"); document.querySelector("#search-query")?.focus(); }
  else if (action === "retry-home") { state.home.loading = false; loadHome(); }
  else if (action === "detail") openDetail(Number(control.dataset.id), control.dataset.kind);
  else if (action === "close-modal" || action === "close-player") {
    modalRoot.querySelector("video")?.pause();
    modalRoot.innerHTML = "";
  } else if (action === "backdrop-close" && event.target === control) modalRoot.innerHTML = "";
  else if (action === "toggle-library") {
    const item = state.detail && Number(state.detail.id) === Number(control.dataset.id)
      ? state.detail
      : [...state.home.trending, ...state.home.movies, ...state.home.shows, ...state.search.results].find(value => Number(value.id) === Number(control.dataset.id) && mediaKind(value) === control.dataset.kind);
    if (item) toggleLibrary(control.dataset.list, item);
  } else if (action === "library-filter") { state.libraryFilter = control.dataset.filter; renderLibrary(); }
  else if (action === "repeat-search") { state.search.query = control.dataset.query; renderSearch(); runSearch(); }
  else if (action === "clear-history") { writeJSON(KEY_HISTORY, []); renderSearch(); }
  else if (action === "open-player") openSourcePicker(state.detail);
  else if (action === "open-trailer") openTrailer(control.dataset.key, state.detail?.title || state.detail?.name || "Film fragmanı");
  else if (action === "manual-stream") openPlayer(state.detail);
  else if (action === "search-addon-sources") {
    const season = Number(document.querySelector("#episode-season")?.value);
    const number = Number(document.querySelector("#episode-number")?.value);
    if (!Number.isInteger(season) || season < 1 || !Number.isInteger(number) || number < 1 || number > 500) {
      showToast("Geçerli sezon ve bölüm numarası girin.");
    } else {
      searchAddonSources(state.detail, { season, number });
    }
  } else if (action === "play-addon-source") {
    startPlayer(state.detail, state.availableStreams, Number(control.dataset.sourceIndex));
  }
  else if (action === "remove-plugin") {
    writeJSON(KEY_PLUGINS, readJSON(KEY_PLUGINS, []).filter(plugin => plugin.id !== control.dataset.id));
    openSettings();
  }
});

document.addEventListener("input", event => {
  if (event.target.id === "search-query" || event.target.id === "search-year") {
    state.search[event.target.id === "search-query" ? "query" : "year"] = event.target.value;
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(runSearch, 350);
  }
});

document.addEventListener("change", event => {
  if (event.target.id === "search-kind") { state.search.kind = event.target.value; runSearch(); }
  else if (event.target.id === "search-sort") { state.search.sort = event.target.value; renderSearch(); }
  else if (event.target.matches("[data-plugin-toggle]")) {
    const plugins = readJSON(KEY_PLUGINS, []);
    const plugin = plugins.find(item => item.id === event.target.dataset.pluginToggle);
    if (plugin) { plugin.enabled = event.target.checked; writeJSON(KEY_PLUGINS, plugins); }
  }
});

document.addEventListener("submit", async event => {
  if (event.target.id === "api-key-form") {
    event.preventDefault();
    const input = event.target.querySelector("#tmdb-key");
    const key = input.value.trim();
    if (!key) { showToast("TMDB API anahtarını girin."); return; }
    const submit = event.target.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Doğrulanıyor…";
    try {
      const url = new URL(`${TMDB}/configuration`);
      url.searchParams.set("api_key", key);
      const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error(response.status === 401 ? "API anahtarı geçersiz." : `Doğrulama başarısız (HTTP ${response.status}).`);
      localStorage.setItem(KEY_API, key);
      modalRoot.innerHTML = "";
      state.home.loading = false;
      state.home.trending = [];
      state.home.movies = [];
      state.home.shows = [];
      showToast("TMDB anahtarı bu cihazda kaydedildi.");
      if (state.tab === "home") loadHome();
    } catch (error) {
      showToast(error.message || "API anahtarı doğrulanamadı.");
      submit.disabled = false;
      submit.textContent = "Anahtarı doğrula ve kaydet";
    }
  } else if (event.target.id === "plugin-form") {
    event.preventDefault();
    const input = event.target.querySelector("#plugin-url");
    const submit = event.target.querySelector('[type="submit"]');
    const errorMessage = event.target.querySelector("#plugin-error");
    submit.disabled = true;
    errorMessage.hidden = true;
    try {
      await installPlugin(input.value.trim());
      openSettings();
      showToast("Manifest doğrulandı ve eklendi.");
    } catch (error) {
      errorMessage.textContent = error.message || "Eklenti yüklenemedi.";
      errorMessage.hidden = false;
      showToast(error.message || "Eklenti yüklenemedi.");
    } finally {
      submit.disabled = false;
    }
  } else if (event.target.matches("#player-form")) {
    // The player form handles its submission in openPlayer.
  }
});

document.addEventListener("click", event => {
  if (event.target.closest("[data-action='clear-api-key']")) {
    localStorage.removeItem(KEY_API);
    modalRoot.innerHTML = "";
    state.home.trending = [];
    state.home.movies = [];
    state.home.shows = [];
    if (state.tab === "home") loadHome();
    showToast("TMDB API anahtarı kaldırıldı.");
  }
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && modalRoot.firstElementChild) {
    modalRoot.querySelector("video")?.pause();
    modalRoot.innerHTML = "";
  }
});

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
}

if (localStorage.getItem(KEY_API)) loadHome();
