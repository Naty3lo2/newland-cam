# Rules for anyone changing this repo

This includes people and AI assistants. Read this before you edit.

- Work on a branch and open a pull request. Do not push to `main`.
- Do not merge, do not deploy, and do not create tags or releases unless Nataly explicitly asks.
- Run `npm test` and `npm run build` before you hand the work over.
- Describe the pull request in plain words. Say what changed and why.
- Update the docs in `docs/` when behavior changes. If you changed a decision, add a short note in `docs/decisions/`.
- Never loosen the delete safeguard in `src/lib/drive.ts`. It must keep refusing folders, unstamped files, and failed reads, and it must only move a file to trash. See `docs/ARCHITECTURE.md`.
- Do not commit secrets, real email addresses, or client data. Use `person@example.com` in examples. The allowlist belongs in the GitHub variable `VITE_ALLOWED_EMAILS`.
- Newland General Construction is the first company. The product name is CUB³D Cam. Do not fork the repo for a new company. Change `src/config/brand.ts`.
- Job-site behavior needs Ryan's sign-off before merge. Nataly is the one who merges.
- The preview site is Cloudflare Pages, not a second GitHub Pages site. Do not point it at the production Google client, the production allowlist, or the production Drive folder. `.github/workflows/preview.yml` deploys that preview. It must not publish GitHub Pages.

The workflow is in `docs/CONTRIBUTING.md`. The map of the docs is in `README.md`.
