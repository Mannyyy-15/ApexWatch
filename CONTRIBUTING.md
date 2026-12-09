# Contributing

Thanks for contributing to ApexWatch.

## Prerequisites

- Node.js 22+ (recommended) and npm
- Firebase project config via environment variables as documented in `README.md` / `.env.example`

## Setup

```bash
npm ci
npm run dev
```

## Before opening a PR

Run the same checks as CI:

```bash
npm run lint
npm run typecheck
npm run build
```

## Guidelines

- Keep changes focused and consistent with the existing code style.
- Do not commit secrets (`.env.local`, service account JSON, API keys).
- Do not weaken Firestore rules or change `src/config/streamProviders.js` data/URLs as part of unrelated refactors unless explicitly intended.
- Prefer `npm ci` in CI/scripts; avoid committing `dist/`, `node_modules/`, or generated update zips except the existing build outputs described in the repo workflow.
- For Firestore changes, update `firestore.rules` and test rules behavior when possible.

## Commit messages

Use clear, conventional-style messages when practical (e.g. `fix(firestore): ...`, `chore(ci): ...`).
