# How we change the app

Nobody pushes straight to `main`. A push to `main` publishes the live site. Nataly is the person who allows that, by merging a pull request.

Ryan also signs off when a change is about how jobsites work: the job name, the job type, the folders, or what the field user sees on a job.

```mermaid
flowchart LR
  issue[Open an issue] --> branch[Make a branch]
  branch --> pr[Open a pull request]
  pr --> tests[Tests pass]
  tests --> signoff[Ryan signs off if it is a jobsite change]
  signoff --> merge[Nataly merges]
  merge --> live[The site publishes]
```

## The steps

1. Open an issue. Use the bug, feature, or feedback template. Do not put real client data in it.
2. Make a branch from the latest `main`. Do the work there.
3. Run `npm test`. Run `npm run build` before you ask for review.
4. Open a pull request. Describe it in plain words: what changed, and why. Fill in the checklist. Update the docs, and add a decision note under `docs/decisions/` when you changed a decision.
5. If the change is a jobsite feature, Ryan signs off before merge. The feature template and the pull request template both have a checkbox for that.
6. Nataly merges. GitHub then runs the tests and publishes the site. If `VITE_ALLOWED_EMAILS` is empty, that publish stops and the current site stays up.

Do not merge your own pull request unless you are Nataly and you mean to publish. Do not create a release or a tag unless she asks.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

`npm run dev` serves http://127.0.0.1:4731/. It works with no email addresses set. The app stays in preview mode.

## Rules that do not bend

- Do not loosen the delete safeguard in `src/lib/drive.ts`. See [ARCHITECTURE.md](ARCHITECTURE.md).
- Do not commit secrets or client data. See [SECURITY.md](SECURITY.md).
- Do not put real email addresses in docs, tests, or pull requests. Use `person@example.com`.
