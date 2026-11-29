# Roadmap

Three lists. Built is in the code today. In testing is the field trial, plus work that is in the code but not turned on yet. Planned is not started.

## Built

- Take photos, or dump them from the camera roll, and keep the original file.
- Tags: Before, Progress, After, and Uncategorized.
- A queue on the phone that survives a closed app or a lost signal.
- Upload into the company Drive, matching folders that already exist.
- Job folder names with a required type, and a warning when a similar job name already exists.
- Voice notes and typed notes, saved under Jobsite Notes.
- A Home Screen icon on the iPhone.
- Quiet renewal of the one-hour Google token.
- Trash only for files this app stamped. Folders and other people's files are refused.
- The sign-in allowlist comes from the GitHub Actions variable `VITE_ALLOWED_EMAILS`.

The build called v1.0.0 is commit `76a7c85`. The allowlist change came after that. See [CHANGELOG.md](../CHANGELOG.md).

## In testing

Nataly, Ryan, and Jamie are trying the app on real jobs. The live site is https://naty3lo2.github.io/newland-cam/.

- Archive & Hide, the data foundation. A job folder can store a shared id, a status (`active`, `archived`, or `hidden`), and an uploading marker. `features.archiveHide` in `src/config/brand.ts` is off, so this build does not write that data and the screens look the same. See [decisions/2026-11-28-archive-hide-folder-metadata.md](decisions/2026-11-28-archive-hide-folder-metadata.md).

Unverified: Jamie is not named in the repository. Nataly and Ryan are named in [SETUP.md](../SETUP.md).

## Planned

- Delete a jobsite, in December.
- Ready for social media, in December.
- A logo field, and note types that can differ per company, both in `src/config/brand.ts`.
- An App Store app. The Home Screen website comes first.
- A public sale. That needs the narrower `drive.file` scope and Google's OAuth verification. Newland stays on the full Drive scope until then.
- A web address of CUB³D Cam's own. The Newland link stays.
- A possible CUB³D organization on GitHub. The code stays on the Naty3lo2 account until that exists.
- A history cleanup for the old email addresses, after Nataly approves it, before outside collaborators join.

Unverified: the App Store, the own domain, and a CUB³D GitHub organization are plans. They are not in the code or the commit history.
