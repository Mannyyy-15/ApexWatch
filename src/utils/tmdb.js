const STORAGE_KEY = 'apexwatch_tmdb_credential';

const readStoredCredential = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

// Resolution order: v4 read token from env, v3 key from env, then whatever the
// user pasted into the in-app setup screen. Without one of these every TMDB
// call returns an empty list, which is why a fresh clone looks like an empty app.
const CREDENTIAL =
  import.meta.env.VITE_TMDB_ACCESS_TOKEN || import.meta.env.VITE_TMDB_API_KEY || readStoredCredential();

const isReadToken = CREDENTIAL.startsWith('eyJ');
const TMDB_ACCESS_TOKEN = isReadToken ? CREDENTIAL : '';
const TMDB_API_KEY = isReadToken ? '' : CREDENTIAL;
const BASE_URL = 'https://api.themoviedb.org/3';
const IMAGE_BASE_URL = 'https://image.tmdb.org/t/p';

const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const REGION = 'IN';

export const hasTmdbCredentials = Boolean(TMDB_API_KEY || TMDB_ACCESS_TOKEN);

/** Save a key or v4 token pasted by the user, then reload so every module re-reads it. */
export const saveTmdbCredential = (value) => {
  const clean = (value || '').trim();
  try {
    if (clean) localStorage.setItem(STORAGE_KEY, clean);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    return false;
  }
  if (clean) window.location.reload();
  return true;
};

// In-memory response cache + in-flight dedupe so a screen with 40 rows never
// fires the same request twice.
const memoryCache = new Map();
const inFlight = new Map();

const request = async (url, retry = 1) => {
  if (!hasTmdbCredentials) return { results: [], error: 'missing-credentials' };

  const cached = memoryCache.get(url);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.data;
  if (inFlight.has(url)) return inFlight.get(url);

  const finalUrl = TMDB_ACCESS_TOKEN
    ? url
    : `${url}${url.includes('?') ? '&' : '?'}api_key=${TMDB_API_KEY}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const run = (async () => {
    try {
      const response = await fetch(finalUrl, {
        signal: controller.signal,
        headers: {
          accept: 'application/json',
          ...(TMDB_ACCESS_TOKEN ? { Authorization: `Bearer ${TMDB_ACCESS_TOKEN}` } : {}),
        },
      });

      // 429 / 5xx are transient: one retry covers the common hiccup.
      if ((response.status === 429 || response.status >= 500) && retry > 0) {
        await new Promise((r) => setTimeout(r, 700));
        inFlight.delete(url);
        return request(url, retry - 1);
      }

      if (!response.ok) {
        console.error('TMDB error', response.status, url);
        return { results: [], error: `http-${response.status}` };
      }

      const data = await response.json();
      memoryCache.set(url, { timestamp: Date.now(), data });
      return data;
    } catch (error) {
      const message = error.name === 'AbortError' ? 'timeout' : 'network';
      console.error('TMDB fetch failed:', message, url);
      return { results: [], error: message };
    } finally {
      clearTimeout(timer);
      inFlight.delete(url);
    }
  })();

  inFlight.set(url, run);
  return run;
};

const withRegion = (url) => `${url}${url.includes('?') ? '&' : '?'}region=${REGION}`;

export const tmdb = {
  fetchTrending: async (type = 'movie', page = 1) => {
    const data = await request(withRegion(`${BASE_URL}/trending/${type}/week?page=${page}`));
    return data.results || [];
  },

  fetchPopular: async (type = 'movie', page = 1) => {
    // TMDB has no /all/popular, so "all" is an interleave of movie + tv.
    if (type === 'all') {
      const [movies, tv] = await Promise.all([
        tmdb.fetchPopular('movie', page),
        tmdb.fetchPopular('tv', page),
      ]);
      const mixed = [];
      for (let i = 0; i < Math.max(movies.length, tv.length); i++) {
        if (movies[i]) mixed.push({ ...movies[i], media_type: 'movie' });
        if (tv[i]) mixed.push({ ...tv[i], media_type: 'tv' });
      }
      return mixed;
    }
    const data = await request(withRegion(`${BASE_URL}/${type}/popular?page=${page}`));
    return data.results || [];
  },

  fetchMovieDetails: async (id) => {
    if (!id || id === 'undefined') return { results: [], error: 'invalid-id' };
    return request(`${BASE_URL}/movie/${id}?append_to_response=credits,videos,recommendations,watch/providers`);
  },

  fetchTVDetails: async (id) => {
    if (!id || id === 'undefined') return { results: [], error: 'invalid-id' };
    return request(`${BASE_URL}/tv/${id}?append_to_response=credits,videos,recommendations,watch/providers`);
  },

  fetchTVSeasonDetails: async (tvId, seasonNumber) => {
    if (!tvId || seasonNumber === undefined) return { results: [] };
    return request(`${BASE_URL}/tv/${tvId}/season/${seasonNumber}`);
  },

  fetchTopRated: async (type = 'movie', page = 1) => {
    const data = await request(withRegion(`${BASE_URL}/${type}/top_rated?page=${page}`));
    return data.results || [];
  },

  fetchNowPlaying: async (page = 1) => {
    const data = await request(withRegion(`${BASE_URL}/movie/now_playing?page=${page}`));
    return data.results || [];
  },

  fetchUpcoming: async (page = 1) => {
    const data = await request(withRegion(`${BASE_URL}/movie/upcoming?page=${page}`));
    return data.results || [];
  },

  fetchDiscover: async (type = 'movie', params = {}) => {
    const search = new URLSearchParams({
      sort_by: 'popularity.desc',
      region: REGION,
      ...params,
    });
    const data = await request(`${BASE_URL}/discover/${type}?${search}`);
    return data.results || [];
  },

  fetchByGenre: async (genreId, type = 'movie') => {
    const data = await request(
      `${BASE_URL}/discover/${type}?with_genres=${genreId}&sort_by=popularity.desc&region=${REGION}`
    );
    return data.results || [];
  },

  fetchIndianTrending: async () => {
    const [movies, tv] = await Promise.all([
      tmdb.fetchDiscover('movie', { with_original_language: 'hi', sort_by: 'popularity.desc' }),
      tmdb.fetchDiscover('tv', { with_original_language: 'hi', sort_by: 'popularity.desc' }),
    ]);
    const mixed = [];
    for (let i = 0; i < Math.max(movies.length, tv.length); i++) {
      if (tv[i]) mixed.push({ ...tv[i], media_type: 'tv' });
      if (movies[i]) mixed.push({ ...movies[i], media_type: 'movie' });
    }
    return mixed;
  },

  fetchRecommended: async (id, type = 'movie') => {
    if (!id || id === 'undefined') return [];
    const data = await request(`${BASE_URL}/${type}/${id}/recommendations?region=${REGION}`);
    return data.results || [];
  },

  search: async (query) => {
    if (!query || !query.trim()) return [];
    const data = await request(
      `${BASE_URL}/search/multi?query=${encodeURIComponent(query)}&region=${REGION}&include_adult=false`
    );
    return (data.results || []).filter((r) => r.media_type !== 'person');
  },

  /**
   * Official, always-resolving "where to watch" links (Netflix / Prime /
   * Hotstar / rent / buy). This is the reliable fallback when no embed host
   * has the title.
   */
  getWatchProviders: (details, region = REGION) => {
    const byRegion = details?.['watch/providers']?.results || {};
    const offer = byRegion[region] || byRegion.US || null;
    if (!offer) return null;
    return {
      link: offer.link || null,
      flatrate: (offer.flatrate || []).map((p) => p.provider_name),
      rent: (offer.rent || []).map((p) => p.provider_name),
      buy: (offer.buy || []).map((p) => p.provider_name),
    };
  },

  getPosterUrl: (path, size = 'w342') =>
    path
      ? `${IMAGE_BASE_URL}/${size}${path}`
      : 'https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=500&q=80',

  getBackdropUrl: (path, size = 'w1280') =>
    path
      ? `${IMAGE_BASE_URL}/${size}${path}`
      : 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1200&q=80',

  /** Responsive srcset for a poster path (saves ~60% image bytes on mobile). */
  getPosterSrcSet: (path) =>
    path
      ? ['w185', 'w342', 'w500'].map((s) => `${IMAGE_BASE_URL}/${s}${path} ${s.slice(1)}w`).join(', ')
      : undefined,

  formatMovie: (item) => {
    if (!item || (!item.id && !item.tmdbId)) return null;

    const crew = item.credits?.crew || [];
    const director = crew.find((c) => c.job === 'Director')?.name || '';
    const writers =
      crew.filter((c) => c.department === 'Writing').slice(0, 2).map((c) => c.name).join(', ') || '';
    const runtime = item.runtime || item.episode_run_time?.[0];

    return {
      id: (item.id || item.tmdbId).toString(),
      tmdbId: (item.id || item.tmdbId).toString(),
      type: item.media_type || (item.first_air_date ? 'tv' : 'movie'),
      title: item.title || item.name || 'Untitled',
      backdrop: tmdb.getBackdropUrl(item.backdrop_path, 'w1280'),
      poster: tmdb.getPosterUrl(item.poster_path, 'w342'),
      // Honest numbers only. No invented scores, ratings or runtimes.
      match: item.vote_average ? `${Math.round(item.vote_average * 10)}%` : null,
      score: item.vote_average ? item.vote_average.toFixed(1) : null,
      year: (item.release_date || item.first_air_date || '').split('-')[0],
      rating: null, // filled from certifications when available; UI hides it otherwise
      duration: runtime
        ? `${Math.floor(runtime / 60)}h ${runtime % 60}m`
        : item.number_of_seasons
        ? `${item.number_of_seasons} Season${item.number_of_seasons > 1 ? 's' : ''}`
        : '',
      seasons: item.seasons || [],
      tags: item.genres ? item.genres.map((g) => g.name) : [],
      description: item.overview || 'No description available yet.',
      cast:
        item.credits?.cast?.slice(0, 10).map((c) => ({
          name: c.name,
          character: c.character,
          profilePath: c.profile_path
            ? tmdb.getPosterUrl(c.profile_path, 'w185')
            : `https://ui-avatars.com/api/?name=${encodeURIComponent(c.name)}&background=random&size=200`,
        })) || [],
      director,
      writers,
      providers: tmdb.getWatchProviders(item),
      recommendations:
        item.recommendations?.results?.slice(0, 10).map(tmdb.formatMovie).filter(Boolean) || [],
    };
  },
};
