const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_STREAM_RESPONSE_BYTES = 256 * 1024;
const MAX_STREAMS_PER_ADDON = 40;
const SUPPORTED_TYPES = new Set(["movie", "series"]);

export function normalizeManifestAddress(address) {
  let url;
  try {
    url = new URL(address.trim());
  } catch {
    throw new Error("Manifest adresi geçerli değil.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Eklenti manifesti kimlik bilgisi içermeyen HTTPS adresi olmalı.");
  }
  url.hash = "";
  if (!url.pathname.endsWith("/manifest.json")) {
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/manifest.json`;
  }
  return url;
}

export function validateStremioManifest(raw, manifestAddress) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Manifest geçerli bir JSON nesnesi değil.");
  }
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const version = typeof raw.version === "string" ? raw.version.trim() : "";
  if (!/^[a-z0-9][a-z0-9._:@-]{0,127}$/i.test(id)) {
    throw new Error("Manifest kimliği geçersiz. Yalnızca harf, rakam ve . _ : @ - kullanılabilir.");
  }
  if (!name || name.length > 100) throw new Error("Manifest adı eksik veya çok uzun.");
  if (!version || version.length > 40) throw new Error("Manifest sürümü eksik veya çok uzun.");
  if (!Array.isArray(raw.resources) || raw.resources.length > 30) {
    if (Array.isArray(raw.scrapers) && raw.scrapers.length > 0) {
      throw new Error("Bu bir Stremio manifesti değil; indirilebilir scraper JavaScript'i içeren sağlayıcı deposu. CineFlow uzaktan kod çalıştırmaz.");
    }
    throw new Error("Bu, desteklenen Stremio eklenti manifest biçimi değil; resources listesi bulunamadı.");
  }

  const resources = [];
  for (const resource of raw.resources) {
    const resourceName = typeof resource === "string" ? resource : resource?.name;
    if (typeof resourceName === "string" && /^[a-z][a-z0-9_-]{0,39}$/i.test(resourceName)) {
      resources.push(resourceName.toLowerCase());
    }
  }
  if (!resources.includes("stream") && !resources.includes("meta")) {
    throw new Error("Manifest movie/series stream veya meta kaynağı sunmuyor.");
  }

  const types = Array.isArray(raw.types)
    ? [...new Set(raw.types.filter(type => typeof type === "string" && SUPPORTED_TYPES.has(type)))]
    : [];
  if (Array.isArray(raw.types) && types.length === 0) {
    throw new Error("Manifest film veya dizi içerik türünü desteklemiyor.");
  }
  const idPrefixes = Array.isArray(raw.idPrefixes)
    ? raw.idPrefixes.filter(prefix => typeof prefix === "string" && prefix.length > 0 && prefix.length <= 64).slice(0, 30)
    : [];
  const manifestURL = normalizeManifestAddress(manifestAddress);
  const baseURL = new URL(manifestURL);
  baseURL.pathname = baseURL.pathname.replace(/\/manifest\.json$/, "").replace(/\/+$/, "");

  return {
    id,
    name,
    version,
    description: typeof raw.description === "string" ? raw.description.slice(0, 300) : "",
    resources: [...new Set(resources)],
    types,
    idPrefixes,
    manifestURL: manifestURL.href,
    baseURL: baseURL.href,
    enabled: true
  };
}

export function addonResourceURL(addon, resource, type, contentID) {
  if (!addon.resources.includes(resource)) throw new Error(`Eklenti ${resource} kaynağını sunmuyor.`);
  if (!SUPPORTED_TYPES.has(type)) throw new Error("İçerik türü desteklenmiyor.");
  if (addon.types.length && !addon.types.includes(type)) throw new Error("Bu eklenti seçilen içerik türünü desteklemiyor.");
  if (typeof contentID !== "string" || !contentID || contentID.length > 300) {
    throw new Error("İçerik kimliği geçersiz.");
  }
  const base = new URL(addon.baseURL);
  const path = base.pathname.replace(/\/+$/, "");
  base.pathname = `${path}/${[resource, type, `${contentID}.json`].map(encodeURIComponent).join("/")}`;
  return base;
}

export function isAllowedAddonStream(stream) {
  if (!stream || typeof stream.url !== "string" || stream.url.length > 4096) return false;
  if (stream.infoHash || stream.ytId || stream.externalUrl) return false;
  if (stream.behaviorHints?.notWebReady) return false;
  if (stream.headers && Object.keys(stream.headers).length > 0) return false;
  try {
    const url = new URL(stream.url);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export async function fetchAddonJSON(url, fetcher = fetch, maxBytes = MAX_MANIFEST_BYTES) {
  let response;
  try {
    response = await fetcher(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      throw new Error("İstek zaman aşımına uğradı.");
    }
    throw new Error("Eklentiye erişilemedi. Ağ bağlantısını ve sunucunun CORS izinlerini kontrol edin.");
  }
  if (!response.ok) throw new Error(`Eklenti sunucusu HTTP ${response.status} döndürdü.`);
  const length = Number(response.headers.get("content-length") || 0);
  if (length > maxBytes) throw new Error(`Eklenti yanıtı ${Math.floor(maxBytes / 1024)} KB sınırını aşıyor.`);
  if (!response.body) throw new Error("Eklenti yanıtı okunamadı.");
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new Error(`Eklenti yanıtı ${Math.floor(maxBytes / 1024)} KB sınırını aşıyor.`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(bytes);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Eklenti geçerli JSON döndürmedi.");
  }
}

export async function loadStremioManifest(address, fetcher = fetch) {
  const manifestURL = normalizeManifestAddress(address);
  const raw = await fetchAddonJSON(manifestURL, fetcher);
  return validateStremioManifest(raw, manifestURL.href);
}

export async function fetchAddonStreams(addons, media, episode, fetcher = fetch) {
  const type = media.media_type === "tv" ? "series" : "movie";
  const imdbID = media.external_ids?.imdb_id;
  const videoIDs = type === "series"
    ? [
        imdbID && episode?.season && episode?.number ? `${imdbID}:${episode.season}:${episode.number}` : "",
        episode?.season && episode?.number ? `tmdb:${media.id}:${episode.season}:${episode.number}` : ""
      ].filter(Boolean)
    : [imdbID, `tmdb:${media.id}`].filter(Boolean);
  if (!videoIDs.length) throw new Error("Kaynak aramak için film veya bölüm kimliği bulunamadı.");
  const activeAddons = addons
    .filter(addon => addon.enabled && Array.isArray(addon.resources) && addon.resources.includes("stream"))
    .filter(addon => !addon.types.length || addon.types.includes(type))
    .slice(0, 20);
  const queries = activeAddons.map(async addon => {
    const videoID = addon.idPrefixes.length
      ? videoIDs.find(id => addon.idPrefixes.some(prefix => id.split(":")[0].toLowerCase().startsWith(prefix.toLowerCase())))
      : videoIDs[0];
    if (!videoID) return { addon, sources: [], skipped: true };
    const url = addonResourceURL(addon, "stream", type, videoID);
    const response = await fetchAddonJSON(url, fetcher, MAX_STREAM_RESPONSE_BYTES);
    const streams = Array.isArray(response.streams) ? response.streams : [];
    const sources = streams.slice(0, MAX_STREAMS_PER_ADDON)
      .filter(isAllowedAddonStream)
      .map((stream, index) => ({
        id: `${addon.id}:${index}`,
        addonName: addon.name,
        title: String(stream.name || stream.title || stream.description || "Yayın kaynağı").slice(0, 160),
        description: String(stream.description || "").slice(0, 300),
        url: stream.url,
        priority: activeAddons.indexOf(addon) * -1
      }));
    return { addon, sources };
  });
  const settled = await Promise.allSettled(queries);
  const sources = [];
  const errors = [];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") {
      if (result.value.skipped) {
        errors.push(`${result.value.addon.name}: desteklenen içerik kimliği bulunamadı.`);
      } else {
        sources.push(...result.value.sources);
      }
    }
    else errors.push(`${activeAddons[index].name}: ${result.reason?.message || "İstek başarısız."}`);
  });
  const seen = new Set();
  const uniqueSources = sources.filter(source => {
    if (seen.has(source.url)) return false;
    seen.add(source.url);
    return true;
  });
  return { sources: uniqueSources, errors, asked: activeAddons.length };
}
