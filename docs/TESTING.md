# Verification

## Automated integration tests (no dependencies)
```sh
npm run check
npm test
```
Seven Node integration tests cover HTTP endpoints, SQLite persistence, CRUD and cascade relations, input validation/loopback Host and origin checks, local and mocked external AI flows including explicit consent, stale previews, prevention of duplicate concurrent calls and fallback.

## Browser smoke test (optional)
Install Playwright in a local development environment and its Chromium browser:
```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node test/smoke.browser.cjs
```
If a compatible browser is installed separately, set `CHROMIUM_PATH` to its executable. The script creates an isolated in-memory CRM, executes UI smoke checks in Chromium and writes screenshots under `docs/` when successful. It does not contact the AI provider.

Initial environment verification: Node and HTTP integration tests passed. The Chromium executable path was unavailable in the cloud sandbox; no screenshot is included unless the browser test is run successfully. External API calls are mocked, not live-billed.
