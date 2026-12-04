# A separate preview site

Date: 2026-12-03

## Context

GitHub Pages for this account all share the origin `naty3lo2.github.io`. A second Pages site would still be that origin. The preview and the live app would share `localStorage`, IndexedDB, and the service worker. A test photo could land in the real queue. A test sign-in could be the real sign-in.

The live site stays at https://naty3lo2.github.io/newland-cam/. This note does not change that.

## Decision

Host one preview on Cloudflare Pages. The address is fixed: every pull request updates the same URL, so the Google client does not change per pull request.

The Pages project name is the GitHub environment variable `CLOUDFLARE_PROJECT_NAME`. It is not written in the workflow. The name to try first is `cubd-cam-preview`, which would make the URL https://cubd-cam-preview.pages.dev/. If that name is taken, pick another and put it in the variable. The app uses the page's own origin for the redirect. It does not contain the project name.

Deploy with `wrangler pages deploy --branch main`. That branch is the production branch of the **preview** Pages project. It is not the GitHub branch `main`, and it does not publish GitHub Pages. Cloudflare's per-branch aliases are not used for sign-in. A different host would not match the one redirect URI registered at Google.

The preview build is `vite build --mode preview`.

- The site base is `/`.
- The app name defaults to `CUB³D Cam Preview` (`VITE_PREVIEW_APP_NAME`).
- The Home Screen title, the document title, and the manifest name and short name use that app name.
- A bar at the top says `PREVIEW — TEST ONLY`. It is not rendered in the production build.
- The manifest id, the theme color, the service-worker cache name, and the icons (a PREVIEW ribbon) differ from production.
- `robots` stays `noindex`.

Preview values come from `src/config/previewIdentity.ts` and can be overridden at build time:

| Variable | Default |
| --- | --- |
| `VITE_PREVIEW_APP_NAME` | CUB³D Cam Preview |
| `VITE_PREVIEW_DRIVE_ROOT_NAME` | CUB³D Cam PREVIEW — TEST ONLY |
| `VITE_PREVIEW_STORAGE_KEY` | the brand `storageKey` plus `-preview` |
| `VITE_PREVIEW_THEME_COLOR` | `#9a3412` |
| `VITE_PREVIEW_ALLOWED_EMAILS` | no default; an empty list blocks Drive |

`VITE_APP_ENV=preview` is the only value in `.env.preview`. The client id is not in that file.

## A separate Google project

The preview does not add a client to the production Google project. It uses a new project, a new OAuth client, and one test Google account that is not a production test user. The steps and the console URLs are in [GOOGLE_CLOUD.md](../GOOGLE_CLOUD.md) and [SETUP.md](../../SETUP.md).

The scopes stay the same as production: `drive` and `userinfo.email`. This change does not edit `brand.oauthScopes`.

The preview allowlist is `VITE_PREVIEW_ALLOWED_EMAILS`. It should be only that test account. The production allowlist `VITE_ALLOWED_EMAILS` is not read by a preview build.

On startup, a preview build refuses every Drive call when any of these are true:

- the preview Drive folder name matches the production folder name
- the preview storage key matches the production storage key
- the preview allowlist is empty

The screen says preview will not use Google Drive, and lists which check failed. `DriveClient` throws the same message, so a later call cannot slip through. `trashFile` is not edited. The constructor check sits in front of it.

## Why

A shared origin would mix test data with real jobs. A shared Google project would put the test redirect on the client Ryan's phone already uses. A shared Drive folder would put test photos in the company tree. The full Drive scope cannot prevent that by itself if someone signs in with the real account. The separate project, the test user, the allowlist, and the folder-name check are the layers. See [SECURITY.md](../SECURITY.md).

Another company uses the same code. They set their own Cloudflare project name, their own preview Google project, and the `VITE_PREVIEW_*` variables. They do not fork the repo.

## How a send fault meets the upload work in PR #10

Preview can pretend the next send fails. The tools are in `src/lib/faultInjection.ts`. The string `CUB3D_PREVIEW_FAULT_INJECTION_v1` is only in that file. `scripts/check-production-bundle.mjs` builds production and fails if that string is in the output. Import this file only from code that is already inside `import.meta.env.VITE_APP_ENV === 'preview'`. That is `src/main.tsx` and the Uploads test panel. Vite then leaves the file out of the production bundle.

The send path does not import the fault file. It calls `consultUploadTransport` in `src/lib/uploadTransport.ts`. Outside a preview build that function returns continue and ignores any listener.

On main today the calls are in `DriveClient.uploadWithMetadata` (before the upload starts) and in the two XHR uploads, `putBlob` and `multipart` (progress, and after Drive returns a file id). Each call sits inside `import.meta.env.VITE_APP_ENV === 'preview'`, so the production bundle drops it. They are not in `trashFile` and not in any delete call.

What each answer does on main:

- `hang` — the send never finishes. The queue already wrote 2% before any bytes moved, so the photo sits there. That is the old stuck row.
- `stall` — the send reports 2% and then never finishes. Same stuck row. The progress hook is also there for a later rebase: it stalls once the loaded bytes reach about 2% of the file.
- `unauthorized` — throws the expired sign-in error before the upload.
- `offline` — throws the network error before the upload.
- `drop-after-success` — the upload is a real one. When Drive returns a file id, the app throws a network error instead of keeping the id. The file is in Drive. The phone thinks the send failed.

`setShortenedUploadLimits` stores a choice. `SHORTENED_UPLOAD_LIMITS` is 2 seconds, 6 seconds, and 2 seconds. Nothing on main reads it, because this build does not time out a send. The checkbox only records the choice.

PR #10 is rebased onto this branch. The send path calls this seam from `src/lib/uploadTransfer.ts`. It does not import `faultInjection.ts`. The steps below are what that rebase did.

1. In `src/lib/uploadTransfer.ts`, at the start of `fetchWithTimeout` and `sendBlobXhr`, call `consultUploadTransport({ phase: 'before-send', total })`.
   - `hang`: return a promise that never settles. Do not start `fetch` or the XHR.
   - `unauthorized`: throw `DriveAuthError`.
   - `offline`: throw `NetworkError`.
   - `stall`: do **not** hang in `before-send` once `sendBlobXhr` owns the body. Start the request. On main, `uploadWithMetadata` still hangs at 2% for `stall`. After the move, delete that hang so the progress event can fire.
   - `continue`: keep the current behavior.
2. In `sendBlobXhr`, inside `xhr.upload.onprogress`, after `loaded` increases, call `consultUploadTransport({ phase: 'progress', loaded, total })`. When the action is `stall` (`loaded / total` is at least 0.02), do not reset the stall timer, do not resolve, and abort the XHR without turning that abort into a second error. The stall timer in PR #10 is what should then unstick the photo. On main, before this rebase, stall never gets that far. The photo stays at 2%. That is expected.
3. Where `sendBlobXhr` would accept a success response that has a file id, call `consultUploadTransport({ phase: 'confirmed', fileId })`. `drop-after-success` throws `NetworkError` with the message `The connection dropped after Drive received the file.` The response already arrived, so Drive has the file. PR #10's lookup by file id or content hash, before the next try, is what should mark it done instead of uploading again. Do not add that lookup here.
4. In `resolveUploadLimits` (`src/lib/uploadLimits.ts`), an explicit override still wins. If there is no override and `shortenedUploadLimits()` is true, use `SHORTENED_UPLOAD_LIMITS`. Otherwise keep the brand defaults.
5. Move the three `consultUploadTransport` calls out of `drive.ts` when `uploadTransfer` replaces `putBlob` and `multipart`, so the seam stays one place. Leave the `previewDriveBlockMessage` check in the `DriveClient` constructor. That one refuses Drive when the preview is not isolated. It is not a test fault.
6. Keep the guard inside `consultUploadTransport`: if `import.meta.env.VITE_APP_ENV` is not `preview`, return continue. Do not call the seam from `trashFile`.

## What this could not check

Unverified: whether the Cloudflare name `cubd-cam-preview` is free, the live Google console labels, the GitHub environment settings, and an iPhone. Those are owner steps. This repository cannot do them.

## Rollback

The preview workflow cannot publish GitHub Pages. It has `contents: read` only. It does not use the Pages artifact actions or the `github-pages` environment. Production still publishes only from `.github/workflows/deploy.yml` on a push to `main`.

To put the preview URL back to an older build, run Deploy preview from `main` and pass that older ref. To remove the site, delete the Pages project in Cloudflare. To remove this code, revert the merge on a new pull request. Do not force-push `main`.
