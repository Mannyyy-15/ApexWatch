# Security Policy

## Reporting

If you discover a security issue, please report it responsibly (do not open a public issue with exploit details). Contact the maintainer through the repository’s security/contact channel listed on GitHub, or open a private report if available.

## Project security notes (ApexWatch)

- **Secrets**: Never commit API keys, OAuth secrets, or Firebase service account files. Client builds must not embed server secrets.
- **Firebase**: Firestore rules live in `firestore.rules`. Review changes carefully; avoid overly broad read/write rules (e.g. public write on sensitive collections).
- **Stream/embed providers**: The app loads third-party iframe/embed sources configured in `src/config/streamProviders.js`. Keep the allowlist in `capacitor.config.json` (`server.allowNavigation`) as narrow as practical for supported hosts.
- **Dependencies**: Run `npm audit` periodically and apply fixes when safe; production builds should use `npm ci`.

## Supported versions

Security fixes are applied to the current `main` branch and recent releases when feasible.
