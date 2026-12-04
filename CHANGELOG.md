# Changelog

The version in `package.json` is `1.0.0`. The build id the app can show is the short git commit.

## Unreleased

### Changed

- Untagged photos for Newland go in a folder named Photos. The name is `defaultTag` in `src/config/brand.ts`. The first upload to a job, or listing that job's files, renames a direct child folder named Uncategorized to Photos when Photos is not already there. The photos stay in the folder. If both folders are already there, neither one is merged, moved, or trashed. A photo queued as Uncategorized uploads into Photos, so the old folder is not created again. If the rename fails, new untagged photos keep using Uncategorized and Photos is not created. Another company whose default folder is still Uncategorized is left alone.

- The Camera tab follows the approved screen. The order is the jobsite, the photo category, Take Photos, Upload Photos, the voice note, then Drive status. The camera-roll button says Upload Photos and still opens the same review. Signed in, Camera shows “Connected to Google Drive”. A connection problem still shows the full warning card. Jobs and Uploads keep that warning at the top. Photos, the queue, voice, and Drive are unchanged.

- The Home Screen icon and the favicon use the company logo on a solid charcoal square. Set `appIcon` and `iconBackgroundColor` in `src/config/brand.ts`. Newland uses the transparent n mark. A company with no logo keeps the gold camera icon. Rebuild with `npm run icons`. iPhones cache the Home Screen icon: delete the app from the Home Screen and add it again from Safari.

### Added

- A preview site, separate from the live GitHub Pages app. It is a Cloudflare Pages project whose name comes from `CLOUDFLARE_PROJECT_NAME` (intended name `cubd-cam-preview`, URL https://cubd-cam-preview.pages.dev/ if that name is free). The preview build uses its own app name (`CUB³D Cam Preview` unless `VITE_PREVIEW_APP_NAME` is set), its own storage key, its own Drive folder, its own allowlist, and a PREVIEW ribbon on the icon and at the top of the screen. It refuses Drive when that isolation is missing. Deploy it with the Actions workflow **Deploy preview**. That workflow cannot publish the live site. See [docs/decisions/2026-12-02-preview-environment.md](docs/decisions/2026-12-02-preview-environment.md).

- A company header on Camera, Jobs, and Uploads. The photo, logo, name, and colors come from `src/config/brand.ts`. Newland uses the framing photo and the n mark. A company with no photo gets a plain bar. A company with no logo gets the name only. Screen titles stay under the header. Photos, Drive, and jobsite actions are unchanged.

### Fixed

- On Edit jobsite, tapping Archive or Hide no longer fades both buttons. Only the tapped button changes, to “Archiving…” or “Hiding…”. The other button keeps its normal look and ignores taps until that save finishes. Restore and Unhide say “Restoring…” and “Unhiding…”.

- Archive and Hide on the Jobs screen. `features.archiveHide` is on for Newland. Archive, Hide, Restore, and Unhide write the job folder status and leave the folder where it is. Sync keeps that status across phones. A status Drive could not read leaves the job as it was. The actions wait while uploads for that job are still going, and they wait while the phone is offline. The delete safeguard is unchanged.
- Archive & Hide data foundation, behind `features.archiveHide`. A job folder can store a shared job id, a status (`active`, `archived`, or `hidden`), and an uploading marker in private Drive appProperties. The delete safeguard is unchanged.
- The sign-in allowlist is no longer stored in the repository. The deploy build reads `VITE_ALLOWED_EMAILS` from a GitHub Actions repository variable, and it refuses to publish when that variable is empty. Commits `54f2b86` and `02d18dc`.
- Added the project knowledge base under `docs/`, plus `AGENTS.md`, issue templates, and a pull request template.

## v1.0.0

Build `76a7c85` (2026-11-28).

First field-test build of Newland Cam, the first CUB³D Cam company.

- Home Screen web app that queues photos and notes on the phone and uploads the original files to the company Google Drive.
- Job folders with a required job type, duplicate-name checks, and notes kept on the job.
- Trash limited to files this app stamped. Folders and unstamped files are refused.
- Quiet renewal of the one-hour Google sign-in, including on the iPhone Home Screen icon.
- Published on GitHub Pages at https://naty3lo2.github.io/newland-cam/.

The GitHub Release for this version should be created from commit `76a7c85`, not from later commits. The allowlist change is newer, so it stays in Unreleased.
