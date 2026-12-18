export function supportedPlaybackURL(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !/\.(m3u8|mp4)$/i.test(url.pathname)) return null;
  return url;
}

export function orderPlaybackSources(sources) {
  const seen = new Set();
  return sources
    .filter(source => source && supportedPlaybackURL(source.url))
    .sort((left, right) => (Number(right.priority) || 0) - (Number(left.priority) || 0))
    .filter(source => {
      const url = new URL(source.url).href;
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    });
}

export function nextPlaybackSource(sources, failedID) {
  const index = sources.findIndex(source => source.id === failedID);
  if (index < 0) return null;
  return sources[index + 1] || null;
}

export function toggleCollection(collection, item) {
  const key = `${item.media_type}:${Number(item.id)}`;
  const index = collection.findIndex(saved => `${saved.media_type}:${Number(saved.id)}` === key);
  if (index >= 0) return collection.filter((_, current) => current !== index);
  return [{ ...item }, ...collection];
}

export function sortMedia(results, sort) {
  const copied = [...results];
  if (sort === "rating") return copied.sort((left, right) => (right.vote_average || 0) - (left.vote_average || 0));
  if (sort === "newest") return copied.sort((left, right) => (right.release_date || "").localeCompare(left.release_date || ""));
  return copied;
}

export function selectTrailer(videos) {
  if (!Array.isArray(videos)) return null;
  const youtubeVideos = videos.filter(video =>
    video?.site === "YouTube" &&
    typeof video.key === "string" &&
    /^[\w-]{11}$/.test(video.key) &&
    ["Trailer", "Teaser"].includes(video.type)
  );
  return youtubeVideos.find(video => video.type === "Trailer" && video.official)
    || youtubeVideos.find(video => video.type === "Trailer")
    || youtubeVideos.find(video => video.type === "Teaser")
    || null;
}
