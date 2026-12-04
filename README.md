# CUB³D Cam

CUB³D Cam is a private jobsite camera for contractors. This repository is the one codebase. Newland General Construction is the first company, and the app on their phones is still named Newland Cam. Another company is a change to `src/config/brand.ts`, not a new copy of the repo.

Ryan takes or dumps photos on his iPhone, tags them Before / Progress / After, and they queue into the company Google Drive. The site runs in the browser. There is no server and no client secret.

## Read this first

- [docs/VISION.md](docs/VISION.md) — what it is, who it is for, and how it is sold
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — how the code is put together, sign-in, and the delete rule
- [docs/GOOGLE_CLOUD.md](docs/GOOGLE_CLOUD.md) — the Google app, the client ID, and the allowlist
- [docs/SECURITY.md](docs/SECURITY.md) — what must never be committed
- [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) — issues, branches, and pull requests
- [docs/ROADMAP.md](docs/ROADMAP.md) — built, in testing, and planned
- [docs/decisions/](docs/decisions/) — why the big choices were made
- [CHANGELOG.md](CHANGELOG.md) — v1.0.0 and what came after
- [AGENTS.md](AGENTS.md) — rules for people and AI assistants working here
- [SETUP.md](SETUP.md) — Google Cloud and the iPhone Home Screen, step by step

## Run it locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://127.0.0.1:4731](http://127.0.0.1:4731). Until `VITE_GOOGLE_CLIENT_ID` is set, the app stays in preview mode: photos can be captured and queued on the phone, and the screen says Google Drive is not connected. Nothing is marked as uploaded. You do not need real email addresses for this.

## Branding a new company

Names, colors, the header photo, and the logo live in `src/config/brand.ts`. The field list is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#branding-a-new-company). Another company is a change to that file, not a new copy of the repo.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Deploy

Do not push to `main` yourself. Open a pull request. Nataly merges, and GitHub Pages publishes the site. The sign-in allowlist is the repository variable `VITE_ALLOWED_EMAILS`. Details are in [SETUP.md](SETUP.md) and [docs/GOOGLE_CLOUD.md](docs/GOOGLE_CLOUD.md).

A preview for phone testing is a separate Cloudflare Pages site, not a second GitHub Pages site. The workflow is **Deploy preview**. Setup is in [SETUP.md](SETUP.md#preview-site).
