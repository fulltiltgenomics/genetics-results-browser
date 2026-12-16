# genetics-results-browser

Live browser available [here](https://annopublic.finngen.fi)

This is the frontend codebase for a variant annotation and interpretation web tool. It also
contains the BFF (backend-for-frontend) in `bff/`, a small Express service that assembles the
annotation tool's per-query data from the backend API and proxies everything else through.

The production nginx config (`nginx.prod.conf`) serves a CSP with `connect-src 'self'`, so the SPA
cannot call external hosts directly — the LD lookup goes through the BFF's `GET /api/v1/ld` proxy
(`LD_API_URL`) the gene annotation from mygene.info through `GET /api/v1/gene_annotation`
(`MYGENE_API_URL`), gnomAD gene constraint and ClinVar counts through `GET /api/v1/gene_constraint`
(`GNOMAD_API_URL`) and the GTEx portal's per-sample expression of a gene through
`GET /api/v1/gtex_expression` (`GTEX_API_URL`). Anything else the browser must reach off-origin needs either a BFF route or an
explicit CSP source.
The one page served under a different policy is `/mcp-app-sandbox.html` (from `public/`): the
chat embeds it, sandboxed without `allow-same-origin`, to host an external MCP server's HTML
view (an MCP App, e.g. DepMap's Data Explorer plots), and a view is inline script by nature.
Its `location` in `nginx.prod.conf` allows that, and eval (DepMap's plots need it, and the frame
has no origin for it to matter), and `frame-ancestors 'self'`; the view inside it
then runs under the narrower policy the proxy page builds from what the server declared
(`src/features/chat/mcpApps/`).

A tab left open across a deploy keeps running the bundle it loaded. Each build bakes a fresh
id into the bundle and emits it as `/version.json` (served no-store like `index.html`); the app
re-reads it when the tab becomes visible and every five minutes and, when the ids differ,
shows a banner offering a reload (`src/features/page/NewVersionBanner.tsx`).

While a deploy runs the app can also say so. It reads `/notice/notice.json` at load, when the
tab becomes visible and every minute (`src/features/page/updateNotice.ts`), and shows an
"is being updated" notice while the file says `{"updating": true}`. The file is not in the
image: the deployment mounts it and `scripts/ui-notice.sh` in the suite repo rewrites it. The
reload banner is held back until the notice clears.

Running the tool requires running the [backend API](https://github.com/fulltiltgenomics/genetics-results-api).
The chat views additionally require the chat backend (`../genetics-mcp-server`).

## Development

### Install requirements

Install node modules:

```
npm install
```

### Dev server and production build

Run the Vite dev server on `:3000` (hot module reload, nothing written to disk):

```
npm run dev
```

Build a production bundle from the TypeScript sources into `static/`:

```
npm run build
```

### Environment variables

Vite always loads the gitignored `.env.local`. The checked-in `.env.<mode>` files are only loaded
when the mode is named explicitly, e.g. `npm run dev -- --mode dev.public` loads `.env.dev.public`.
Available modes: `dev`, `dev.finngen`, `dev.public`, `prod`, `prod.finngen`, `prod.public`.

| variable | meaning |
| --- | --- |
| `VITE_TARGET` | `finngen` (requires auth) or `public` |
| `VITE_API_URL` | base URL of the BFF, e.g. `http://localhost:5001/api` |
| `VITE_CHAT_URL` | base URL of the chat backend, e.g. `http://localhost:4000/chat` |
| `VITE_APP_NAME` | product name shown in the UI, defaults to `FinnGenie` |
| `VITE_SHOW_TOOLS_CONTROL` | `false` hides the chat options' Tools row (the Code execution switch); anything else, unset included, shows it. A deployment that hides it picks its users' surface through chat-backend's `DEFAULT_TOOL_PROFILE`; a user's stored choice still applies. The image build sets it from `--build-arg SHOW_TOOLS_CONTROL` |
| `VITE_SHOW_TOOLS_BUTTON` | `false` hides the Tools entry in the "Help and data" menu (the list of what the assistant can call); anything else, unset included, shows it. Independent of `VITE_SHOW_TOOLS_CONTROL`. The image build sets it from `--build-arg SHOW_TOOLS_BUTTON` |

The BFF reads `GENETICS_API_URL`, `GENETICS_API_TOKEN`, `BFF_PORT`, `RESULTS_CACHE_MAX`,
`RESULTS_CACHE_TTL_MS`, `LD_API_URL`, `MYGENE_API_URL`, `GNOMAD_API_URL`, `GENE_ANNOTATION_CACHE_MAX`,
`GENE_ANNOTATION_CACHE_TTL_MS`, `GTEX_API_URL`, `GTEX_EXPRESSION_CACHE_MAX`,
`GENE_ASSOCIATION_CACHE_MAX` and `GENE_ASSOCIATION_MAX_WINDOW` — see
`bff/.env.example`. It also reads `NODE_ENV`:
anything but `production` (which `bff/Dockerfile` sets) reflects the request origin as permissive
CORS, so the dev browser can call the BFF cross-origin at `http://localhost:5001/api`.

`GENETICS_API_TOKEN` is the shared internal secret and is sent as `Authorization: Bearer` on
**every** call to genetics-results-api, including the generic `/api` passthrough. (The `/api/v1/ld`,
`/api/v1/gene_annotation`, `/api/v1/gene_constraint` and `/api/v1/gtex_expression` routes are the
upstream calls that do not carry it — they target the external `LD_API_URL`, `MYGENE_API_URL`,
`GNOMAD_API_URL` and `GTEX_API_URL`, not genetics-results-api.) It is not just service
credentials: it is the trusted-proxy marker that makes results-api believe the forwarded
`X-Goog-Authenticated-User-Email`, so an auth-enforcing API rejects browser traffic without it.
Unset in dev, where the dev API runs without auth. A caller's own bearer `Authorization` is
never overwritten; a non-Bearer one (e.g. Basic) is replaced, since the two cannot share one
header and results-api has no Basic path.

### Local dev startup sequence

In development the data flow is: browser → Vite (`:3000`) → BFF (`:5001`) → genetics-results-api (`:2000`).

`VITE_API_URL` points at the BFF, so `npm run dev` alone won't serve data. You need three processes running:

```
# 1. genetics-results-api on :2000, started separately from ../genetics-results-api
# 2. the BFF on :5001
npm run bff:dev
# 3. the Vite dev server on :3000
npm run dev
```

The chat views do not go through the BFF — they call the chat backend directly at `VITE_CHAT_URL`.
Since the landing page (`/`) is the chat, that backend (from `../genetics-mcp-server`, listening on
the port `VITE_CHAT_URL` names) is a fourth process needed for a fully working app.

### Linting, type checking and tests

```
npm run lint      # eslint over the repo (flat config in eslint.config.mjs)
npm run lint:fix  # eslint --fix
npm run typecheck # tsc --noEmit over src/
npm run bff:typecheck # tsc -p bff/tsconfig.json over bff/ (sources + tests)
npm test          # vitest unit/component tests under src/ (jsdom, MSW-mocked API)
npm run bff:test  # vitest tests for the BFF
npm run e2e       # Playwright end-to-end specs in e2e/ (headless chromium)
```

`npm run build` does not check types — Vite strips them during the build — so the
`typecheck` scripts are what catch type errors. Two are needed because the root
`tsconfig.json` only includes `src/`: `typecheck` covers the frontend and
`bff:typecheck` covers the BFF. Pull requests run both in CI before the build.

`npm test` runs two vitest projects from one config: **logic** (`src/store/*.test.ts` — zustand
stores and pure munging) under the node environment with `isolate: false`, and **ui**
(everything else under `src/`) under jsdom with the MSW setup and per-file isolation. The
config also sets `VITE_API_URL` for the run: vitest's mode is `test`, there is no `.env.test`
among the six deploy targets, and without it the axios client gets an undefined base — the MSW
handlers match on `*/api/v1/…`, so every request missed. `VITE_CHAT_URL` is deliberately left
unset; the chat features build fetch URLs from it directly and their tests match the shape that
produces.

`scripts/install-git-hooks.sh` and `scripts/doc-drift-lib.sh` are copies written by
genetics-results-suite's `scripts/vendor.py`; edit them there. `scripts/lint-staged.sh` is
this repo's own.

`scripts/lint-staged.sh` runs eslint over the **staged** files from the `pre-commit` hook
and **blocks the commit** on an error. Only errors block: warnings are advisory, and
`@typescript-eslint/no-explicit-any` and `react-hooks/exhaustive-deps` are deliberately
warnings rather than errors, being strictness preferences rather than defect detectors.
eslint here is **not** type-aware — the type-checked presets re-run the TypeScript program
on every invocation, and the `typecheck` scripts already cover that.

A worktree needs its own `npm install`: eslint resolves the plugins named in
`eslint.config.mjs` relative to that config, so the main checkout's copy cannot stand in
for it, and the gate fails the commit rather than passing it unchecked when it finds none.
`git commit --no-verify` is the deliberate bypass. Run `scripts/install-git-hooks.sh` once
per clone to wire `core.hooksPath`, which no clone carries; it is shared across worktrees,
so that one run covers every worktree too.

`npm run e2e` reuses an already-running dev server, or starts one in `dev.public` mode; specs that
need real data still require the API and the BFF to be up. `E2E_PORT` points the specs at a dev
server on another port than 3000.

`e2e/perf/assoc-perf.mjs` measures the gene page's variant association tab against live data —
bytes and time to load, frame times while zooming, panning and scrolling the table, and the
latency of selecting a region in the track and of opening a row — and
`e2e/perf/trace-scroll.mjs` breaks a table scroll down by timeline event. Both take `PERF_BASE_URL` and need a dev-mode server, since the
`window.__assocPerf` counters they read exist only there; see the header of each.

### Docker images

The frontend image builds the bundle and serves `static/` with nginx. The env file and the data
config baked in are selected by build args:

```
docker build --build-arg DEPLOY_ENV=prod --build-arg DATA_SOURCE=public \
  --build-arg APP_NAME=FinnGenie -t genetics-results-browser .
```

`DEPLOY_ENV` (`dev`/`prod`) and `DATA_SOURCE` (`finngen`/`public`) pick `.env.$DEPLOY_ENV.$DATA_SOURCE`,
`src/config.$DATA_SOURCE.json` and `nginx.$DEPLOY_ENV.conf`.

The BFF has its own image, built from the repo root:

```
docker build -f bff/Dockerfile -t genetics-results-bff .
```
