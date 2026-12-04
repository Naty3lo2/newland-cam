# Roadmap

Three lists. Built is in the code today. In testing is the field trial. Planned is not started.

## Built

- Take photos, or dump them from the camera roll, and keep the original file.
- Tags: Before, Progress, and After. A photo with no tag goes in Photos.
- A queue on the phone that survives a closed app or a lost signal.
- Upload into the company Drive, matching folders that already exist.
- Job folder names with a required type, and a warning when a similar job name already exists.
- Voice notes and typed notes, saved under Jobsite Notes.
- A Home Screen icon on the iPhone.
- Quiet renewal of the one-hour Google token.
- Trash only for files this app stamped. Folders and other people's files are refused.
- The sign-in allowlist comes from the GitHub Actions variable `VITE_ALLOWED_EMAILS`.
- A company header on Camera, Jobs, and Uploads. The logo, the photo, and the colors are set in `src/config/brand.ts`.

The build called v1.0.0 is commit `76a7c85`. The allowlist change came after that. See [CHANGELOG.md](../CHANGELOG.md).

## In testing

Nataly, Ryan, and Jamie are trying the app on real jobs. The live site is https://naty3lo2.github.io/newland-cam/.

- Upload reliability. A send shows “Preparing upload” until bytes actually move, then “Sending — XX%”. A stalled send aborts instead of holding the queue. An `uploading` row left by a closed app goes back to the queue when the app opens, becomes visible, comes online, or is shown again. The phone’s copy stays until Drive confirms the file. A second try looks up the photo’s id or its hash in the job, so a lost confirmation does not upload it twice. See [decisions/2026-12-02-upload-reliability.md](decisions/2026-12-02-upload-reliability.md).
- A preview site on Cloudflare Pages, at a fixed URL, with its own Google project and its own test account. The intended URL is https://cubd-cam-preview.pages.dev/. The project name is the variable `CLOUDFLARE_PROJECT_NAME`, so it can change if that name is taken. The live site is still GitHub Pages. See [decisions/2026-12-02-preview-environment.md](decisions/2026-12-02-preview-environment.md). Unverified: the Cloudflare project and the Google project are not created by this repository. Nataly creates them.

- Archive & Hide. Edit jobsite can archive a job or hide it from the app. The Jobs screen lists active jobs, with Archived and Hidden sections for restore and unhide. The Drive folder stays where it is. `features.archiveHide` is on in `src/config/brand.ts` for Newland. See [decisions/2026-11-29-archive-hide-on-the-jobs-screen.md](decisions/2026-11-29-archive-hide-on-the-jobs-screen.md).
- The Home Screen icon is Newland's logo on a charcoal square (`#11161c`). A company with no logo in `appIcon` keeps the gold camera. iPhones keep the previous icon until it is deleted from the Home Screen and added again in Safari. See [decisions/2026-11-28-company-logo-app-icon.md](decisions/2026-11-28-company-logo-app-icon.md).
- The Camera tab layout. The order is jobsite, photo category, Take Photos, Upload Photos, then the voice note. The camera-roll button says Upload Photos. Signed in, Camera says Connected to Google Drive. A connection problem still shows the full warning, at the bottom of Camera and at the top of Jobs and Uploads. See [decisions/2026-11-29-camera-tab-layout.md](decisions/2026-11-29-camera-tab-layout.md).
- Untagged photos go in a folder named Photos. The first upload to a job, or listing that job's files, renames a direct child folder named Uncategorized to Photos when Photos is not already there. If both folders exist, they stay as they are. See [decisions/2026-11-29-untagged-folder-photos.md](decisions/2026-11-29-untagged-folder-photos.md).

Unverified: Jamie is not named in the repository. Nataly and Ryan are named in [SETUP.md](../SETUP.md).

## Planned

- Delete a jobsite, in December.
- Ready for social media, in December.
- Note types that can differ per company, in `src/config/brand.ts`.
- An App Store app. The Home Screen website comes first.
- A public sale. That needs the narrower `drive.file` scope and Google's OAuth verification. Newland stays on the full Drive scope until then.
- A web address of CUB³D Cam's own. The Newland link stays.
- A possible CUB³D organization on GitHub. The code stays on the Naty3lo2 account until that exists.
- A history cleanup for the old email addresses, after Nataly approves it, before outside collaborators join.

Unverified: the App Store, the own domain, and a CUB³D GitHub organization are plans. They are not in the code or the commit history.
