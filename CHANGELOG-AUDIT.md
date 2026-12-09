# CHANGELOG-AUDIT.md

This file records material changes made during the production-quality improvement work (Phase 0+), the reasons, affected files, tests run, and unresolved risks.

## Baseline (Phase 0) — 2026-12-09 (local repo state)
- Branch: `improve/production-quality` (created from `main`)
- Head before edits in this audit session: `093223e Merge v1.0.115 upstream history into the v1.0.116 release tree` (working tree had uncommitted onboarding/profile/boot-flow fixes in prior context; this session starts from current working tree state)
- Node: v25.4.0, npm: 11.8.0
- `npm ci`: initially failed due to locked native module files (LeftHandedPath); re-ran successfully after clearing locking processes.
- `npm run build` (vite build + scripts/zip.js): **PASS** (6.16s, produced `dist/`, `public/update-1.0.116.zip`, `public/version.json`).
- `npx tsc --noEmit` (script `lint` runs tsc only): **PASS** (no output).
- `npm run lint`: runs `tsc --noEmit` only (no ESLint configured against app sources). This is a known gap (Phase 4).

### Key inventory findings (from repo inspection)
- **Firestore data integrity risks (critical):**
  - `src/utils/firestore.js`: watchlist writes `addedAt: Date.now()` (number) when signed-in; also stores progress locally with `updatedAt: Date.now()`. Rules (`firestore.rules`) validate timestamps as `request.time` on create paths in many places and expect `number` in some validators (e.g. `isValidUser`, `isValidProfile`, `isValidWatchProgress`, `isValidListItem` use `is number` checks in current rules — but also compare `createdAt == request.time` on create). This is inconsistent/misaligned vs client using `serverTimestamp()` for some writes and numeric for others. `createNewProfile` sets `hasOnboarded:false`, `createdAt/updatedAt: Date.now()` then writes with `serverTimestamp()` in the Firestore write — mixed. Profile validator in rules does **not** allow `hasOnboarded`, `preferredGenres`, `preferredLanguages` (and only allows optional `pin`, `preferredLanguage`). Onboarding writes those fields via `updateUserProfile` → `updateDoc(profileRef, {...data, updatedAt: serverTimestamp()})`; rules `isValidProfile` will reject updates that include those keys (and update allowlist only permits `name, avatarUrl, isKid, pin, preferredLanguage, updatedAt`). This is a blocker for onboarding persistence.
  - `firestoreService.updateUserProfile` swallows errors (`console.warn`) and returns `undefined` — callers cannot detect failure (silent data loss risk).
  - `firestoreService.createNewProfile` on Firestore error returns a local-shaped object but does **not** persist to Firestore; callers may proceed assuming cloud profile exists.
  - Guest fallback is used on many Firestore errors (permission/network) — but prompt requires: **for signed-in users, do not silently fall back to localStorage after permission/auth/network errors**; surface “Not synced” and allow retry. Current behavior contradicts this.
- **Secrets / security:**
  - `vite.config.js` injects `process.env.GEMINI_API_KEY` via `define: { 'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY) }` and `@google/genai` is in dependencies. No active Gemini usage found in `src/` (search shows only package/vite config references) — likely unused (Phase 2 must remove if unused).
  - `index.html` sets `viewport ... maximum-scale=1, user-scalable=no` (disables zoom) — accessibility violation.
  - `capacitor.config.json`: `allowNavigation: ["*"]` (too broad).
  - `vercel.json` only sets cache/CORS headers for `version.json` and `update-*.zip`; missing baseline security headers (X-Content-Type-Options, Referrer-Policy, Permissions-Policy, HSTS). CSP not present.
- **CI / releases:**
  - Two workflows: `.github/workflows/build-android.yml` (push main + workflow_dispatch) installs deps with `npm install --legacy-peer-deps`, builds, uploads artifact, and **publishes a GitHub Release on main pushes** with debug APK + `public/update-*.zip` + `public/version.json` (tag `v<version>`). Also runs on tags? condition is odd.
  - `.github/workflows/build.yml` (push/PR main + workflow_dispatch) uses `npm ci || npm install`, JDK setup via `actions/setup-java@v3`, different steps; uploads artifact only. Overlapping/duplicated.
  - Both workflows have had recent failures (per prompt notes). Prompt requires: single verification workflow for PR/main, single release workflow (manual/tag), no debug APK published as “release” on every main push, use `npm ci` only, consistent JDK/action pinning strategy, concurrency, minimal permissions.
- **PWA/manifest:** `public/manifest.json` declares `logo.png` as both `192x192` and `512x512` (same file) — likely incorrect; needs real icons/maskable. `start_url`, `scope`, `display` present.
- **Lint/quality:** no ESLint config running against app source; `lint` is tsc only. No test framework configured (no Vitest/Jest/Playwright scripts).
- **Architecture:** `AppContext.jsx` is large/global; `movieRows` previously cached in localStorage (now removed per recent commits) — still in-memory only. Many `console.warn` in services.
- **Docs:** `README.md` may be stale (mentions Gemini?). Will audit in Phase 11.

## Changes made (to be appended as work proceeds)
- (none yet beyond this file)
## Continuation pass - 2026-12-09 (this session)

### CI / workflows
- Added .github/workflows/ci.yml (Node 22, npm ci, lint/typecheck/build, concurrency, minimal contents read).
- Added .github/workflows/android-release.yml (manual workflow_dispatch + tag v*; builds debug APK artifact; on tags attaches APK + public/update-*.zip + public/version.json to GitHub Release). Replaced publishing debug releases on every push to main.
- Removed .github/workflows/build.yml and .github/workflows/build-android.yml.

### Docs / repo hygiene
- Rewrote README.md (removed stale Gemini instructions, added scripts/CI notes).
- Added SECURITY.md and CONTRIBUTING.md.

### App behavior (Firestore result handling / UX)
- src/context/AppContext.jsx: wrapped new-user init (user doc + first profile create) in try/catch; on failure routes to profiles with cleared profile state.
- MovieDetails.jsx, Hero.jsx, ProfileLibrary.jsx, MovieGrid.jsx: inspect firestoreService results for watchlist/history actions; log when not synced/queued where appropriate.
- VideoPlayer.jsx: logs when progress save is queued (res.queued).

### Lint / tooling
- eslint.config.js present (flat config) with eslint-plugin-react-hooks; npm run lint runs ESLint. npm run typecheck runs tsc --noEmit.
- Verified: npm run lint (0 errors, warnings only), npm run typecheck (pass), npm run build (pass); build still runs scripts/zip.js.

### Notable remaining risks
- firestore.rules: tv_cast_sessions and tv_cast_receivers remain allow read, write: if true (unchanged).
- Many ESLint warnings remain (unused vars, hooks deps).
- public/manifest.json still uses logo.png for 192/512 icons.
- No Vitest/RTL/Playwright or Firestore emulator rule tests added.
- AppContext.jsx still large; deeper refactors deferred.
- Capacitor allowNavigation was narrowed earlier; verify required embed hosts (vidsrc.net was removed previously).

## Core Audit Remediation Pass - 2026-12-09
- **Firestore rules & client alignment:**
  - `firestore.rules`: Expanded `watchProgress` `allow update` `affectedKeys()` allowlist to include `progress`, `title`, `poster`, `backdrop`, `year`, `season`, `episode`, and `genres` so subsequent episode/progress updates are not rejected.
  - `src/utils/firestore.js`: Mapped `contentType === 'tv'` to `'series'` in `addToWatchlist` to match Firestore rules.
  - `src/utils/storage.js`: Added corrupted JSON detection and automatic cleanup in `storage.get`.
- **Security & CI cleanup:**
  - Removed unused plaintext-password `src/utils/mockAuth.js`.
  - `.github/workflows/build-ios.yml`: Upgraded Node to 22, removed `VITE_GEMINI_API_KEY` from `.env` generation, and removed `|| true` from `xcodebuild ... | xcpretty` (added `set -o pipefail`) so Xcode build failures fail CI properly.
  - `vercel.json`: Added `Strict-Transport-Security` header (`max-age=63072000; includeSubDomains; preload`).
- **PWA & assets:**
  - Generated dedicated `public/icon-192.png` (192x192) and `public/icon-512.png` (512x512) from `public/logo.png` using `sharp`.
  - Updated `public/manifest.json` to reference the dedicated icons with `any maskable` purpose, added `scope: "/"`, and changed `orientation` from `portrait` to `any`.
  - Updated `public/sw.js` (`apexwatch-v3`) to precache the new icon assets.
- **Automated testing & CI:**
  - Added `tests/storage.test.mjs` and `tests/audit-invariants.test.mjs` using `node:test`.
  - Added `"test": "node --test tests/*.test.mjs"` to `package.json` and wired `npm test` into `.github/workflows/ci.yml`.
