<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/2a86849c-d4fd-4ea7-83fe-3e4dd4402f58

## Required: a TMDB key

The catalog comes from TMDB. Without a key every list is empty.

1. Sign in at https://www.themoviedb.org/settings/api (free)
2. Copy the **API Key (v3)** or the **API Read Access Token (v4)**
3. Either paste it into the setup screen the app shows on first run, or put it in
   [.env.local](.env.local) as `VITE_TMDB_API_KEY=...` / `VITE_TMDB_ACCESS_TOKEN=...`

See [.env.example](.env.example) for the full list.

## Playback sources

- **Free to Watch row** — Internet Archive feature films, native `<video>`, MP4, no ads, no key.
- **Everything else** — third-party embed hosts listed in `src/config/streamProviders.js`.
  That file is the only place URLs live; add, remove or reorder a host there.

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`
