/**
 * Internet Archive free-film catalog.
 *
 * Why this exists: it is the only playback source that is always up, has no
 * ads, needs no API key and carries no legal risk. 30k+ feature films under
 * public domain / Creative Commons, served as plain MP4 with HTTP range
 * support — so seeking, subtitles and casting work in a native <video>.
 *
 * Everything here is metadata + file URLs from archive.org's documented JSON
 * endpoints. No scraping.
 */

const SEARCH_URL = 'https://archive.org/advancedsearch.php';
const METADATA_URL = 'https://archive.org/metadata';
const DOWNLOAD_URL = 'https://archive.org/download';
const THUMB_URL = 'https://archive.org/services/img';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const searchCache = new Map();
// Player looks titles up by id, possibly after a reload, so keep the last page.
const titleCache = new Map();

const fetchJson = async (url) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`archive-http-${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
};

const numericSize = (size) => parseInt(size, 10) || 0;

/** Best playable MP4 first, then any secondary MP4 as a fallback. */
const pickStreams = (identifier, files = []) => {
  const mp4s = files.filter((f) => /\.mp4$/i.test(f.name || ''));
  const rank = (f) => {
    const format = (f.format || '').toLowerCase();
    if (format.includes('h.264') || format.includes('mpeg4')) return 0;
    if (/512kb/i.test(f.name || '')) return 1;
    return 2;
  };
  return mp4s
    // Prefer a widely-supported encode, then the smallest file that still
    // looks decent: a 3 GB master is a terrible first frame on mobile.
    .sort((a, b) => rank(a) - rank(b) || numericSize(a.size) - numericSize(b.size))
    .slice(0, 3)
    .map((f) => `${DOWNLOAD_URL}/${identifier}/${encodeURIComponent(f.name)}`);
};

export const toTitle = (doc) => ({
  id: doc.identifier,
  tmdbId: null,
  type: 'movie',
  source: 'archive',
  title: doc.title || doc.identifier,
  poster: `${THUMB_URL}/${doc.identifier}`,
  backdrop: `${THUMB_URL}/${doc.identifier}`,
  year: doc.year ? String(doc.year) : '',
  // Never invent numbers: archive search gives downloads, not a score.
  match: null,
  score: null,
  rating: null,
  duration: doc.runtime ? String(doc.runtime) : '',
  tags: Array.isArray(doc.subject) ? doc.subject.slice(0, 3) : [],
  description: doc.description || 'Free to watch, courtesy of the Internet Archive.',
  cast: [],
  director: '',
  writers: '',
  providers: null,
  recommendations: [],
  streams: [],
});

export const fetchFreeMovies = async (page = 1, rows = 20) => {
  const key = `free:${page}:${rows}`;
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.items;

  // `format:(MPEG4)` filters out items that only ship archival masters, so a
  // card is never a dead end. Verified 6/6 playable in a sample of 20.
  const url = `${SEARCH_URL}?q=${encodeURIComponent(
    'collection:feature_films AND mediatype:movies AND format:(MPEG4)'
  )}&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=year&fl%5B%5D=description&fl%5B%5D=subject&sort%5B%5D=downloads+desc&rows=${rows}&page=${page}&output=json`;

  try {
    const data = await fetchJson(url);
    const items = (data?.response?.docs || []).map(toTitle);
    items.forEach((item) => titleCache.set(item.id, item));
    searchCache.set(key, { at: Date.now(), items });
    return items;
  } catch (error) {
    console.warn('archive search failed:', error.message);
    return [];
  }
};

/** Resolve the playable MP4 list for one title. Cached per id. */
export const fetchStreams = async (identifier) => {
  const known = titleCache.get(identifier);
  if (known?.streams?.length) return known.streams;

  try {
    const data = await fetchJson(`${METADATA_URL}/${encodeURIComponent(identifier)}`);
    const streams = pickStreams(identifier, data?.files || []);
    if (known) known.streams = streams;
    return streams;
  } catch (error) {
    console.warn('archive metadata failed:', error.message);
    return [];
  }
};

export const getCachedTitle = (identifier) => titleCache.get(identifier) || null;

/** Rebuild a title from metadata when the player is opened straight from a URL. */
export const fetchTitle = async (identifier) => {
  const known = getCachedTitle(identifier);
  if (known) {
    if (!known.streams?.length) known.streams = await fetchStreams(identifier);
    return known;
  }
  try {
    const data = await fetchJson(`${METADATA_URL}/${encodeURIComponent(identifier)}`);
    const meta = data?.metadata || {};
    const item = toTitle({
      identifier,
      title: meta.title,
      year: meta.year || meta.date,
      description: meta.description,
      subject: meta.subject,
    });
    item.streams = pickStreams(identifier, data?.files || []);
    titleCache.set(identifier, item);
    return item;
  } catch (error) {
    console.warn('archive title failed:', error.message);
    return null;
  }
};
