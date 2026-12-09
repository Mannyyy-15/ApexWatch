<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# ApexWatch

ApexWatch is a Vite + React app (also packaged for Android/iOS via Capacitor) with Firebase auth and Firestore sync, TMDB-powered catalog data, and third-party embed playback.

## Required: a TMDB key

The catalog comes from TMDB. Without a key, lists will be empty.

1. Sign in at https://www.themoviedb.org/settings/api (free)
2. Copy the **API Key (v3)** or **API Read Access Token (v4)**
3. Either paste it into the setup screen the app shows on first run, or put it in [.env.local](.env.local) as `VITE_TMDB_API_KEY=...` / `VITE_TMDB_ACCESS_TOKEN=...`

See [.env.example](.env.example) for the full list of environment variables.

## Playback sources

- **Free to Watch row** — Internet Archive feature films, native `<video>`, MP4 (no extra key).
- **Everything else** — third-party embed hosts listed in `src/config/streamProviders.js`. That file is the only place those URLs live; add, remove, or reorder hosts there.

## Run locally

**Prerequisites:** Node.js 22+ (recommended) and npm.

1. Install dependencies:
   ```bash
   npm ci
   ```
2. Configure TMDB (and any Firebase env vars your build expects) in [.env.local](.env.local) as needed.
3. Run the dev server:
   ```bash
   npm run dev
   ```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Vite dev server |
| `npm run build` | Production web build + `scripts/zip.js` (update bundle assets) |
| `npm run preview` | Preview production build |
| `npm run lint` | ESLint (`eslint .`) |
| `npm run lint:fix` | ESLint with `--fix` |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm run cap:sync` | Sync Capacitor native projects |
| `npm run build:apk` | Build web, sync, then assemble Android debug APK (Windows: uses `gradlew.bat`) |

## Firebase / Firestore

- Client config is in `src/firebase.js` (uses `VITE_*` env vars where applicable).
- Firestore security rules are in [`firestore.rules`](firestore.rules). Deploy rules with the Firebase CLI when you change them; do not weaken rules to “make the app work”.

## CI

- **CI** workflow runs lint, typecheck, and build on push/PR to `main`.
- **Android Release** workflow builds a debug APK (and, on tag pushes `v*`, can attach artifacts to a GitHub Release). See `.github/workflows/`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) if present; keep changes aligned with existing code style and run `npm run lint`, `npm run typecheck`, and `npm run build` before opening a PR.

## Security

See [SECURITY.md](SECURITY.md) for reporting and project notes.
