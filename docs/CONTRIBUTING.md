# How we change the app

Nobody pushes straight to `main`. A push to `main` publishes the live site. Nataly is the person who allows that, by merging a pull request.

Ryan also signs off when a change is about how jobsites work: the job name, the job type, the folders, or what the field user sees on a job.

```mermaid
flowchart LR
  branch[Feature branch] --> build[Build]
  build --> ci[Tests on the pull request]
  ci --> pr[Pull request]
  pr --> preview[Deploy preview]
  preview --> phone[iPhone test as the test account]
  phone --> approval[Approval]
  approval --> merge[Owner merges]
  merge --> live[deploy.yml publishes production]
  live --> check[Verify production]
```

## The steps

Open an issue when it helps. Use the bug, feature, or feedback template. Do not put real client data in it.

1. Make a feature branch from the latest `main`. Do the work there. Do not push to `main`.
2. Build it. `npm run build` is the production build. `npm run build:preview` is the preview build. Run both when the change can affect either one.
3. Tests run in CI. `.github/workflows/ci.yml` runs on the pull request. It installs, tests, builds production, checks the production bundle, and builds preview. It has no secrets. `person@example.com` in that production build is a placeholder so CI can build. It is not the live allowlist, and that bundle is not deployed. `deploy.yml` still refuses to publish when `VITE_ALLOWED_EMAILS` is empty.
4. Open a pull request. Describe it in plain words: what changed, and why. Fill in the checklist. Update the docs, and add a decision note under `docs/decisions/` when you changed a decision.
5. Deploy the preview. On GitHub, open **Actions**, choose **Deploy preview**, and run it **from `main`**. The input is the branch name or the pull request number. GitHub asks the owner to approve the preview environment. It may ask twice, once before the build and once before the upload to Cloudflare. Do not run the workflow file that lives on the pull request branch. That file is not the one we trust, and the environment should reject it.
6. On the iPhone, open the preview app and sign in as the dedicated test account. The address is `https://<CLOUDFLARE_PROJECT_NAME>.pages.dev/`. The bar says **PREVIEW — TEST ONLY**. Do not sign in with the account that holds the real jobs.
7. Approve the pull request. Ryan also approves when the change is a jobsite feature: the job name, the job type, the folders, or what the field user sees on a job. The pull request template has a checkbox for that.
8. The owner merges. GitHub then runs `deploy.yml`, which tests, builds, and publishes the live site. If `VITE_ALLOWED_EMAILS` is empty, that publish stops and the current site stays up. The preview workflow does not run on that merge.
9. Verify production. Open https://naty3lo2.github.io/newland-cam/ and confirm the live app does not show the preview bar.

Do not merge your own pull request unless you are Nataly and you mean to publish. Do not create a release or a tag unless she asks.

The preview site and the Google project behind it are set up once. The steps are in [SETUP.md](../SETUP.md). A future company repeats that setup with their own Cloudflare project name, their own Google project, and their own `VITE_PREVIEW_*` values. They do not fork the repo.

Do not merge your own pull request unless you are Nataly and you mean to publish. Do not create a release or a tag unless she asks.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
npm run build:preview
npm run check:workflows
```

`npm run dev` serves http://127.0.0.1:4731/. It works with no email addresses set. The app stays in preview mode.

## Rules that do not bend

- Do not loosen the delete safeguard in `src/lib/drive.ts`. See [ARCHITECTURE.md](ARCHITECTURE.md).
- Do not commit secrets or client data. See [SECURITY.md](SECURITY.md).
- Do not put real email addresses in docs, tests, or pull requests. Use `person@example.com`.
