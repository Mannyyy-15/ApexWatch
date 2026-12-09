# ApexWatch — Deep Audit & Fix Plan

Repo: `Mannyyy-15/ApexWatch` @ `main` (v1.0.115)
Stack: React 19 + Vite 6 + Tailwind 4 + Capacitor 8 (Android/iOS) + Firebase + TMDB
Scope: playback sources, speed, navigation, UI, correctness, security.

---

## 0. The headline problems

| # | Problem | Root cause | Impact |
|---|---------|-----------|--------|
| 1 | App looks empty / "source broken" | **No TMDB credentials in the repo.** `tmdb.js` reads `VITE_TMDB_API_KEY` / `VITE_TMDB_ACCESS_TOKEN`, both absent, so every call returns `{results: []}`. `.env.example` does not mention TMDB at all. | Whole catalog blank on a fresh clone |
| 2 | Video "doesn't work" | 5 hardcoded third-party embed iframes; `onError` on an iframe **never fires** for 403/500/"not found", so auto-failover is dead code | Black screen with no recovery |
| 3 | Slow / janky | ~700 posters rendered with no `loading="lazy"`; 40-row home refetch on every visit; 2-5 MB `movieRows` JSON parsed on boot | 3-6 s stalls on mid-range Android |
| 4 | Back button broken on web | No URL routing, no `pushState`; view state is React-only | Browser back leaves the app |
| 5 | Fake metadata shown as real | `rating: item.adult ? 'R' : 'PG-13'`, duration fallback `'2h 15m'`, match fallback `'85%'` | Every card shows invented data |

---

## 1. Video source

### What exists
`src/components/VideoPlayer.jsx`

```js
const SERVERS = [
  { id: 'vidlink',   ... },  // vidlink.pro
  { id: 'vidsrc_sh', ... },  // vidsrc.sh
  { id: 'videasy',   ... },  // player.videasy.to
  { id: 'vidsrc_pm', ... },  // vidsrc.pm
  { id: '2embed',    ... },  // 2embed.cc
];
```

All five are unlicensed embed aggregators. They:
- rotate domains (`.sh`, `.pm`, `.to`, `.cc`) precisely because they get blocked;
- inject popunder ads (hence the existing popup limiter and `referrerPolicy="no-referrer"`);
- rate-limit / geo-block, so "works for me" ≠ "works for every title";
- carry real takedown/legal exposure if the app is distributed (Play Store, App Store, GitHub releases).

### Why the current failover never works
- `onError` on `<iframe>` fires only for network-level failures, never for an HTTP 403, a 200 "Video not found" page, or a spinner forever. So `handleIframeError` is effectively unreachable.
- The watchdog only shows a **prompt** after 12 s and waits for a tap.
- Nothing knows which provider actually has the title.

### The honest answer on "a source that always works"
There isn't one, and any site claiming it is rotating domains weekly. What can be built that *always gives the user something*:

**Tier 1 — official playback (always available)**
- YouTube trailer / teaser in-app (TMDB `videos`, already integrated in Hero).
- TMDB `watch/providers` deep link: "Watch on Netflix / Prime / JioHotstar" with the correct regional offer (flatrate / rent / buy). TMDB returns this for IN/US/global and it does not break.

**Tier 2 — embed providers, properly architected**
- One registry file, priority-ordered, per-title capability flags (`movie` / `tv` / `anime`).
- Real health detection: `load` event + first postMessage/playback signal within N seconds; on timeout auto-advance to next provider **once**, then tell the user plainly.
- Per-provider timeout, per-title memory of the last working provider (`localStorage`), so repeat views start on the server that worked.

**Tier 3 — self-hosted**
- For a legal product: your own HLS catalog (`hls.js` is already the right fit) or public-domain/Internet-Archive titles. This is the only route that is guaranteed and shippable on stores.

**Recommendation:** ship Tier 1 + Tier 2 now (fixes "broken" without lying), keep Tier 3 as the publishing path. The provider list moves to one file so swapping a dead domain is a one-line change, not a code hunt.

---

## 2. Speed & smoothness

| Finding | File | Fix |
|---|---|---|
| ~700 imgs load eagerly | MovieRow, MovieGrid, Discover, CategoryRow/View, ProfileLibrary, MovieDetails | `loading="lazy"` except first row + `decoding="async"`, explicit `width/height`, `srcSet` for posters (w185/w342/w500) |
| 40 TMDB rows refetched on every Home visit | `MovieGrid.jsx` (`useEffect` → `loadContent()` on mount) | module-level in-flight promise; fetch once per session, refresh on pull-to-refresh only |
| Duplicate/parallel identical requests | `tmdb.js` | in-flight promise map + `AbortController` 8 s timeout + 1 retry on 429/5xx |
| 2-5 MB `movieRows` in localStorage, parsed at boot | `AppContext.jsx:222` | drop persistence; keep in memory. Persist only `Continue Watching` (already cached separately) |
| SW network-first for JS/CSS | `public/sw.js` | cache-first for `/assets/*` (hashed), network-first for navigation, SWR for images |
| Hero autoplays YouTube iframe and keeps it running off-screen | `Hero.jsx` | IntersectionObserver: mount trailer only when visible; pause carousel when hidden |
| YouTube iframe per hovered card | `MovieRow.jsx` | keep, but only after 900 ms and only on `(hover: hover)` devices |
| `will-change: transform` on every card | `index.css` `.tv-focusable` | remove blanket rule, apply on the focused element only |
| 40+ `backdrop-blur` layers simultaneously | NavigationIsland, MovieRow, MovieDetails | drop to one surface per screen; blur is the #1 Android fill-rate killer |
| Page transition runs during data fetch | `App.jsx` slide variants + `popLayout` | use `mode="wait"` short crossfade (160 ms); prefetch target view data before animating |
| Global `console.*` monkey patch in prod | `App.jsx:429` | dev-only |
| Rows not isolated | MovieRow | `content-visibility: auto; contain-intrinsic-size` on row wrappers |

---

## 3. Navigation

| Finding | Fix |
|---|---|
| No URL routing — no deep links, no share, back leaves app | Hash-based route sync (`#/title/movie/603`) driven by `currentView`; `pushState` on `navigateTo`, `popstate` → `goBack`. No router dependency needed for 9 views. |
| Capacitor `backButton` listener never removed | store the `PluginListenerHandle`, call `.remove()` in cleanup |
| `goBack()` calls `CapApp.exitApp()` in browsers | guard with `Capacitor.isNativePlatform()` |
| View history stack unbounded, duplicates on re-entry | cap at 20, skip push when the target equals the previous entry |
| Nav island unmounts on details/player → search state lost on return | keep mounted, hide via CSS when in immersive views |
| Scroll position lost on back | save `scrollTop` per view, restore on return |
| `AnimatePresence` on 5 always-mounted overlays | already lazy — keep |

---

## 4. UI / UX

| Finding | Fix |
|---|---|
| Hero is `80dvh` on mobile → first row barely visible | 60-64dvh, tighten internal padding |
| Skeleton uses `-mt-20` then content uses `mt-8` → visible jump | one shared wrapper margin |
| Emoji in row titles (🔥 🇮🇳 😢) — inconsistent on Android, clashes with the premium glass look | keep the emotion, drop the emoji glyphs; use a small accent bar + consistent title case |
| 3 redundant hero navigation controls (arrows, vertical list, dots) | arrows on desktop, dots on mobile, delete the vertical list |
| `user-scalable=no` + global `user-select:none` | allow zoom; scope `user-select: none` to controls only (accessibility) |
| Invisible failures: a failed fetch just removes a row, no retry | row-level error state + "Retry" + offline banner |
| No safe-area handling under the notch/home bar | `env(safe-area-inset-*)` on nav island + player controls |
| Resume shows a 10 s toast with no position | "Resume 12:34" button label, persists on the card |
| Focus rings only defined for TV mode | shared `:focus-visible` ring for keyboard users |

---

## 5. Correctness (data lies to the user)

| Finding | File |
|---|---|
| `rating` derived from the `adult` flag → every title is "R" or "PG-13" | `tmdb.js formatMovie` |
| Fabricated `duration: '2h 15m'`, `match: '85%'` fallbacks | `tmdb.js` |
| `match` is `vote_average * 10` presented as a personal match % (Netflix implies affinity) | relabel as "Rating" |
| `fetchPopular('all')` → `fetchTrending('all')` (region ignored) | `tmdb.js` |
| Progressive chunk rendering only applies on `i===0`, then the whole array is replaced → scroll jump + lost rows | `MovieGrid.jsx:240-254` |
| `MovieCard` is `memo` but consumes context → all cards re-render on any watchlist toggle | `MovieRow.jsx` |
| `heroCache`/`movieRows` in one giant context → every consumer re-renders | `AppContext.jsx` |
| Episode progress keyed on movie id only, so S2E3 overwrites S1E2 position | `VideoPlayer.jsx` |

---

## 6. Security

| Finding | Severity | Fix |
|---|---|---|
| `tv_cast_sessions` and `tv_cast_receivers` are `allow read, write: if true` — anyone can enumerate and overwrite any cast session | **High** | `create: if true` (needs the pairing code) but `update/delete: if false`; sessions are ephemeral so a new id is generated per cast |
| Firebase web API key committed | Informational | keys are public by design for web; protection comes from rules. Do not commit service-account keys |
| `google-services.json` committed | Low | acceptable for a public app; keep the SHA-1 restricted |
| Production console interception stores and broadcasts 100 log lines (may include tokens) | Medium | dev-only |
| `sandbox` missing on the embed iframe | Medium | restrict `allow-popups` (the popup limiter exists because of this) |

---

## 7. Competitor comparison

| Capability | Netflix | Prime Video | JioHotstar | ApexWatch today | Plan |
|---|---|---|---|---|---|
| Playback source | own CDN | own CDN | own CDN | 5 rotating pirates | Official links + registry failover |
| "Where to watch" | — | — | — | no | **add (TMDB providers)** |
| Resume with position | yes | yes | yes | toast only | labelled resume |
| Stable deep links | yes | yes | yes | no | hash routes |
| Skeleton → content without jump | yes | yes | yes | jumps | shared layout |
| Search: instant, keyboard-navigable | yes | yes | yes | dropdown only | keep + Enter/history |
| Rows: restrained typography | yes | yes | yes | emoji + italic caps | typographic cleanup |
| Offline shell | yes | yes | yes | network-first | app-shell cache |
| Per-title availability / quality badge | yes | yes | yes | no | provider + quality chips |
| Trailer as fallback when streaming fails | yes | yes | yes | hero only | in player |

---

## 8. Execution order

**P0 — make it work at all**
1. TMDB credentials: `.env.example`, boot-time credential check with a clear setup screen.
2. `tmdb.js` hardening (timeout, dedupe, retry, honest metadata).
3. `streamProviders.js` registry + real player failover + "Where to watch".
4. Home fetch-once + drop the localStorage dump.

**P1 — make it fast**
5. Lazy images + `srcset` everywhere; row isolation.
6. Hero trailer visibility gate; card hover gate.
7. Service-worker caching strategy.

**P2 — make it navigable**
8. Hash routing + back button + scroll restore + nav persistence.

**P3 — make it look right**
9. Hero height, skeleton/content alignment, safe areas, focus rings, typography pass.

**P4 — security**
10. Cast session rules; dev-only console; iframe sandbox.

Each phase is a separate commit with a one-line rationale, so it can be reverted independently.

---

## 9. What "always works" realistically means

- Metadata: TMDB (free, stable, needs a key) + a local fallback catalog so the UI is never empty.
- Playback: official provider deep links (always resolvable) → trailer (always playable) → embed registry with real health checks (best effort).
- Never: a promise that an unlicensed embed is up. Nobody can keep that promise; the plan makes failure visible and recoverable instead of a black screen.
