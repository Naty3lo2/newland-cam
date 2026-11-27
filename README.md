# Newland Cam

Private jobsite camera for Newland General Construction. Ryan takes or dumps photos on his iPhone, tags them Before / Progress / After, and they queue into the company Google Drive. The same app can be rebranded for another CUB³D contractor from `src/config/brand.ts`.

This is a Vite + React + TypeScript progressive web app. It runs in the browser. There is no server and no client secret in the repo.

## Run it locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://127.0.0.1:4731](http://127.0.0.1:4731). Until `VITE_GOOGLE_CLIENT_ID` is set, the app stays in preview mode: photos can be captured and queued on the phone, and the screen says Google Drive is not connected. Nothing is marked as uploaded.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Deploy and connect Drive

Follow [SETUP.md](SETUP.md). That guide covers the Google Cloud project, the OAuth client, the allowlist, iPhone Home Screen install, and what `drive` vs `drive.file` means for matching existing folders.
