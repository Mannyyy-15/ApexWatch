/**
 * Playback host registry — the single place that knows provider URLs.
 *
 * Order = failover order. Checked in a real browser on 2026-12-20:
 *
 *   cinezo           player.cinezo.live   plays movie 550 (Fight Club), 693134
 *                    (Dune Part Two), 1291608 (Dhurandhar) and TV 1399/1/1
 *                    (Game of Thrones). Video reaches readyState 4 in ~3 s.
 *                    No bot gate. No postMessage events — the player saves
 *                    its own resume position.
 *   bingeapi         bingeapi.st         documented 12-server failover inside
 *                    one iframe, no ads, sends play/time/error events.
 *                    Cloudflare Turnstile can appear on VPN / datacenter IPs.
 *   vidsrc_pk        embed.vidsrc.pk     HLS player, auto source. Blocked the
 *                    stream on a datacenter IP in testing, so it sits below.
 *   vidsrc_sh        vidsrc.sh           classic VidSrc, mirrors on vidsrc.me.
 *   ２embed           2embed.cc           old standby, rate-limits hard.
 *   trailer          YouTube             TMDB trailer, last resort.
 *
 * Removed on 2026-12-20 (tested dead or unusable):
 *   vidlink.pro   player loaded a bogus h265 URL, never played
 *   autoembed.co  bot challenge ("rotate the circle"), stream never started
 *   vidfast.pro   Cloudflare 403 "you have been blocked"
 *   vidsrc.buzz   403 Forbidden
 *   vidsrc.pm     429 rate-limited, video stuck at readyState 0
 *
 * These are third-party aggregators: unlicensed, ad-supported and prone to
 * domain changes. Observed reality, not a promise. To replace a host, edit
 * ONE entry here — nothing else in the app hardcodes these URLs.
 */
export const STREAM_PROVIDERS = [
  {
    id: 'cinezo',
    label: 'Cinezo',
    quality: 'HD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://player.cinezo.live/embed/tv/${id}/${season}/${episode}?autoplay=true&primarycolor=E50914&poster=false&chromecast=true&servericon=true&setting=true&pip=true`
        : `https://player.cinezo.live/embed/movie/${id}?autoplay=true&primarycolor=E50914&poster=false&chromecast=true&servericon=true&setting=true&pip=true`,
  },
  {
    id: 'bingeapi',
    label: 'BingeAPI',
    quality: 'HD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://bingeapi.st/embed/tv/${id}/${season}/${episode}?color=E50914&autoplay=1&autonext=1&right_click=0`
        : `https://bingeapi.st/embed/movie/${id}?color=E50914&autoplay=1&right_click=0`,
  },
  {
    id: 'vidsrc_pk',
    label: 'VidSrc.pk',
    quality: 'HD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://embed.vidsrc.pk/tv/${id}/${season}/${episode}`
        : `https://embed.vidsrc.pk/movies/${id}`,
  },
  {
    id: 'vidsrc_sh',
    label: 'VidSrc',
    quality: 'SD',
    supports: ['movie', 'tv'],
    build: ({ id, type, season, episode }) =>
      type === 'tv'
        ? `https://vidsrc.sh/embed/tv/${id}/${season}/${episode}`
        : `https://vidsrc.sh/embed/movie/${id}`,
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
    build: ({ trailerKey, startTime }) =>
      trailerKey
        ? `https://www.youtube.com/embed/${trailerKey}?autoplay=1&mute=0&controls=1&rel=0&playsinline=1${startTime > 0 ? `&start=${Math.floor(startTime)}` : ''}`
        : null,
  },
];

const FALLBACK_ORDER = STREAM_PROVIDERS.filter((p) => p.id !== 'trailer').map((p) => p.id);

export const providersFor = (type = 'movie') => {
  const wanted = type === 'tv' ? 'tv' : 'movie';
  return STREAM_PROVIDERS.filter((p) => p.supports.includes(wanted));
};

export const getProvider = (id) =>
  STREAM_PROVIDERS.find((p) => p.id === id) || STREAM_PROVIDERS[0];

export const buildStreamUrl = (provider, movie, season = 1, episode = 1, startTime = 0) => {
  if (!provider || !movie) return null;
  const id = movie.tmdbId || movie.id;
  if (!id) return null;
  const url = provider.build({
    id,
    type: movie.type || 'movie',
    season: season || 1,
    episode: episode || 1,
    trailerKey: movie.trailerKey,
    startTime: startTime || 0,
  });
  // A provider can return null when it cannot serve the title (e.g. no trailer key).
  // Skip to the next provider instead of ending on an empty frame.
  if (provider.id === 'trailer' && !url) {
    return buildStreamUrl(getProvider(FALLBACK_ORDER[0]), movie, season, episode, startTime);
  }
  return url;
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

/**
 * Normalise the postMessage payloads the different hosts send into one shape:
 *   { kind: 'time' | 'play' | 'pause' | 'ended' | 'seek' | 'duration' | 'error',
 *     currentTime?, duration?, message? }
 * Hosts that send nothing (Cinezo) simply return null; the watchdog then
 * relies on the user interacting with the frame.
 */
const VIDLINK_KINDS = {
  timeupdate: 'time',
  play: 'play',
  playing: 'play',
  pause: 'pause',
  ended: 'ended',
  seeked: 'seek',
  seek: 'seek',
  error: 'error',
};

export const parsePlayerEvent = (data) => {
  if (!data || typeof data !== 'object') return null;

  // VidLink: { type: 'PLAYER_EVENT', data: { event, currentTime, duration } }
  if (data.type === 'PLAYER_EVENT' && data.data) {
    const d = data.data;
    const kind = VIDLINK_KINDS[String(d.event || '').toLowerCase()];
    if (!kind) return null;
    return {
      kind,
      currentTime: typeof d.currentTime === 'number' ? d.currentTime : undefined,
      duration: typeof d.duration === 'number' ? d.duration : undefined,
      message: kind === 'error' ? String(d.message || d.error || 'playback error') : undefined,
    };
  }

  // BingeAPI: { source: 'bingeapi_player', event, info }
  if (data.source === 'bingeapi_player') {
    const ev = String(data.event || '').toLowerCase();
    const n = Number(data.info);
    if (ev === 'time' || ev === 'seek') return { kind: ev, currentTime: Number.isFinite(n) ? n : 0 };
    if (ev === 'duration') return { kind: 'duration', duration: Number.isFinite(n) ? n : 0 };
    if (ev === 'play' || ev === 'playing') return { kind: 'play' };
    if (ev === 'pause') return { kind: 'pause' };
    if (ev === 'ended') return { kind: 'ended' };
    if (ev === 'error') return { kind: 'error', message: String(data.info || 'playback error') };
    return null;
  }

  return null;
};
