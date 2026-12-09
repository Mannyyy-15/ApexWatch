/**
 * Playback host registry — the single place that knows provider URLs.
 *
 * Order = failover order. Measured alive on 2026-12-09 (HTTP 200 + a real
 * player document for both /movie/550 and /tv/1399/1/1):
 *
 *   vidlink.pro     82 KB   ~1.2 s   has a postMessage bridge (progress sync)
 *   autoembed.co     4 KB   ~0.9 s   fastest shell
 *   vidsrc.sh       81 KB   ~2.0 s
 *   vidfast.pro    217 KB   ~1.9 s
 *   vidsrc.pm       69 KB   ~4.7 s
 *   2embed.cc        8 KB   ~1.8 s
 *
 * Removed because they stopped resolving:
 *   player.videasy.to / videasy.net, moviesapi.club, vidsrc.xyz
 * Removed because they are redirect shells, not players:
 *   vidsrc.net, embed.su, vidbinge.dev
 *
 * These are third-party aggregators: unlicensed, ad-supported and prone to
 * domain changes. Observed reality, not a promise. To replace a host, edit
 * ONE entry here — nothing else in the app hardcodes these URLs.
 */
export const STREAM_PROVIDERS = [
  {
    id: 'vidlink',
    label: 'VidLink',
    quality: 'HD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://vidlink.pro/tv/${id}/${season}/${episode}?primaryColor=E50914&autoplay=true`
        : `https://vidlink.pro/movie/${id}?primaryColor=E50914&autoplay=true`,
  },
  {
    id: 'autoembed',
    label: 'AutoEmbed',
    quality: 'HD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://autoembed.co/tv/tmdb/${id}-${season}-${episode}`
        : `https://autoembed.co/movie/tmdb/${id}`,
  },
  {
    id: 'vidsrc_sh',
    label: 'VidSrc',
    quality: 'HD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://vidsrc.sh/embed/tv/${id}/${season}/${episode}`
        : `https://vidsrc.sh/embed/movie/${id}`,
  },
  {
    id: 'vidfast',
    label: 'VidFast',
    quality: 'HD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://vidfast.pro/tv/${id}/${season}/${episode}?autoPlay=true`
        : `https://vidfast.pro/movie/${id}?autoPlay=true`,
  },
  {
    id: 'vidsrc_pm',
    label: 'VidSrc Mirror',
    quality: 'SD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://vidsrc.pm/embed/tv/${id}/${season}/${episode}`
        : `https://vidsrc.pm/embed/movie/${id}`,
  },
  {
    id: '2embed',
    label: '2Embed',
    quality: 'SD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://www.2embed.cc/embedtv/${id}&s=${season}&e=${episode}`
        : `https://www.2embed.cc/embed/${id}`,
  },
  {
    // Always available: TMDB ships trailer keys for nearly every title and
    // YouTube does not go down. Last resort so the player never goes black.
    id: 'trailer',
    label: 'Trailer',
    quality: 'HD',
    supports: ['movie', 'tv'],
    build: ({ trailerKey }) =>
      trailerKey
        ? `https://www.youtube.com/embed/${trailerKey}?autoplay=1&mute=0&controls=1&rel=0&playsinline=1`
        : null,
  },
];

const FALLBACK_ORDER = STREAM_PROVIDERS.filter((p) => p.id !== 'trailer').map((p) => p.id);

export const providersFor = (type = 'movie') =>
  STREAM_PROVIDERS.filter((p) => p.supports.includes(type));

export const getProvider = (id) =>
  STREAM_PROVIDERS.find((p) => p.id === id) || STREAM_PROVIDERS[0];

export const buildStreamUrl = (provider, movie, season = 1, episode = 1) => {
  if (!provider || !movie) return null;
  const id = movie.tmdbId || movie.id;
  if (!id) return null;
  return provider.build({
    id,
    type: movie.type || 'movie',
    season: season || 1,
    episode: episode || 1,
    trailerKey: movie.trailerKey,
  });
};

const LAST_SERVER_KEY = 'apexwatch_last_server';

/** Start on the host that actually played last time. */
export const getPreferredProviderId = (type) => {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_SERVER_KEY) || 'null');
    if (saved?.id && providersFor(type).some((p) => p.id === saved.id)) return saved.id;
  } catch {
    /* corrupt or blocked storage */
  }
  return FALLBACK_ORDER[0];
};

export const rememberProvider = (id) => {
  try {
    localStorage.setItem(LAST_SERVER_KEY, JSON.stringify({ id, at: Date.now() }));
  } catch {
    /* storage full */
  }
};
