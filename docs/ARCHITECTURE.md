# How the app is built

CUB³D Cam is a website that runs on the phone. There is no server and no client secret. The phone talks to Google directly.

## Stack

- React and TypeScript, built with Vite
- Tailwind for the layout
- A progressive web app: a manifest, a service worker, and Home Screen icons
- Vitest for tests, oxlint for lint
- IndexedDB (through the `idb` library) for the queue on the phone
- `exifr` to read the camera clock and GPS from a photo
- Google Identity Services for sign-in in a desktop browser
- Google Drive API for folders and files

The live site is GitHub Pages, under `/newland-cam/`. Local development stays at http://127.0.0.1:4731/ and does not use that subpath. Node 22 is what the deploy workflow uses.

## Environments

There are three ways to run the same code.

| | Live site | Preview | Local dev |
| --- | --- | --- | --- |
| Host | GitHub Pages | Cloudflare Pages | your computer |
| Address | https://naty3lo2.github.io/newland-cam/ | `https://<project>.pages.dev/` | http://127.0.0.1:4731/ |
| Build | `npm run build` | `npm run build:preview` | `npm run dev` |
| Base path | `/newland-cam/` | `/` | `/` |
| Allowlist | `VITE_ALLOWED_EMAILS` | `VITE_PREVIEW_ALLOWED_EMAILS` | `.env.local` |
| Drive folder | `driveRootFolder` in `brand.ts` | `CUB³D Cam PREVIEW — TEST ONLY`, unless overridden | the same as the build you are running |
| Google project | the production project | a separate preview project | whichever client id is in `.env.local` |

`<project>` is the GitHub variable `CLOUDFLARE_PROJECT_NAME`. The intended value is `cubd-cam-preview`.

GitHub Pages was not used for the preview because every Pages site on this account shares the origin `naty3lo2.github.io`. The preview would have shared storage and the service worker with the live app.

The preview URL does not change per pull request. Deploy preview publishes with `--branch main` on that Pages project, which keeps the one address Google already trusts. A per-branch Cloudflare alias is a different host. Sign-in is not set up for it.

`src/config/environment.ts` reads `VITE_APP_ENV`. Only `preview` switches the app name, the storage key, the Drive folder, and the allowlist. Any other value, including a missing one, keeps production behavior. The production build does not load `.env.preview`.

A preview build shows `PREVIEW — TEST ONLY` at the top and names itself from `VITE_PREVIEW_APP_NAME` (default `CUB³D Cam Preview`). Those strings are not in the production screen. The production manifest id, cache name, and icons stay as they were.

If the preview folder name matches production, the storage key matches production, or the preview allowlist is empty, the preview build refuses every Drive call and says why.

Another company keeps this repo. They change `src/config/brand.ts` for the live app, and they set their own preview variables and their own Cloudflare project. The names are not hardcoded in the workflow.

`public/robots.txt` asks search engines not to index the site. The repository itself is public. See [SECURITY.md](SECURITY.md).

## Folder map

- `src/config/brand.ts` — the company settings. This is the white-label point.
- `src/config/headerBrand.ts` — fills in a header when a company leaves a field blank.
- `public/brand/` — that company's header photo and logo.
- `src/components/` — the screens: camera, jobs, uploads, notes, and sheets.
- `src/state/` — the shared app state.
- `src/lib/` — sign-in, Drive, the queue, photos, notes, and job names.
- `src/lib/drive.ts` — Drive calls, including the delete safeguard.
- `src/lib/jobFolderMeta.ts` — the shared job id, archive/hide status, and the uploading marker. Writes stay off while `features.archiveHide` is false.
- `src/lib/jobVisibility.ts` — which jobs are active, archived, or hidden, and the rules for changing that status.
- `public/` — icons, the company logo, and `robots.txt`.
- `scripts/make-icons.mjs` — rebuilds the Home Screen icons from `appIcon` in `brand.ts`.
- `scripts/generate-assets.py` — rebuilds the tiny photo fixtures used by tests.
- `.github/workflows/deploy.yml` — tests, builds, and publishes the live site when `main` changes.
- `.github/workflows/preview.yml` — manual preview deploy to Cloudflare Pages. It does not publish GitHub Pages.
- `.github/workflows/ci.yml` — tests and both builds on a pull request. It has no secrets.

## From the phone to Drive

```mermaid
flowchart LR
  phone[Phone] --> queue[Queue saved on the phone]
  queue --> drive[Company Google Drive]
  drive --> job[One job folder]
  job --> slots[Before, Progress, After, Photos, Notes]
```

A photo is taken in the app, or chosen from the camera roll. A note is spoken or typed. The original file is stored in the queue on the phone. Losing signal does not drop a file that was already queued.

When the person is signed in, the app uploads into this tree. Names come from `brand.ts`. The job folder name looks like `2026-11 Example Client - 100 Main St - Kitchen`. The job type is required.

```text
Company folder
  Jobs
    Year-month Client - Street - Type
      Before
      Progress
      After
      Photos
      Jobsite Notes
```

Photos is the folder for a picture with no Before, Progress, or After tag. The name is `defaultTag` in `src/config/brand.ts`.

An existing job may still have a folder named Uncategorized. The first upload into that job, or the first time its files are listed, renames that direct child folder to Photos when Photos is not already there. The files stay in the folder. Matching ignores capital letters and surrounding spaces. If both folders are already there, the app leaves both. It does not merge them, move files between them, or trash either one. New untagged photos go to Photos. If the rename fails, untagged photos keep going into Uncategorized and Photos is not created. A folder named Uncategorized that is nested inside another folder is not renamed.

Ryan's Front Desk and Estimator bots read these folders. They should look for Photos first and fall back to Uncategorized. They should not assume the two folders were merged. If both are present, photos may be in either one. Unverified: those bots are not in this repository.

The app matches folders that already exist. Differences in capital letters or dashes do not create a second folder. The same photo bytes are not uploaded twice to the same job.

## Upload queue

The queue lives in IndexedDB, database version 3. The original file stays there until Drive confirms the upload. A photo keeps its job, category, capture time, and location on that row. A written note keeps its text. A voice note keeps its audio. This app does not store photo markup. There is no markup field.

The row’s id is stable. It is also written on the Drive file as `uploadId`, next to `contentHash` and `jobsiteFolderId`. Before each send, the app looks for that id or that hash in the job. It does not decide from the file name. If Drive already has the file, the row is marked already there and the bytes are not sent again.

The screen says “Preparing upload” until Drive reports bytes. Then it says “Sending — XX%”. It does not show a percent before that.

One attempt stops if the file upload sends no new bytes for 45 seconds, if the whole attempt passes 5 minutes, or if one Drive request passes 45 seconds. Those three limits are `stallMs`, `attemptMs`, and `requestMs` in `src/lib/uploadLimits.ts`. `upload` in `src/config/brand.ts` can change them for a company. The 5 minute limit also covers a hang that is not the file upload. The next photo is not left waiting past that.

A dropped connection, a stall, HTTP 429, and a Drive server error use the existing waits and then try again. The attempt count is stored on the row, so a restart does not reset it. After the limit, the row says “Upload failed — Retry”. A manual Retry starts the count over. If Google sign-in has expired, sending stops, the rows stay queued, and the line is “Google Drive reconnection required”.

If the app closed or the send hung, startup, coming back to the screen, coming online, and `pageshow` put an `uploading` row with no live attempt back to `queued`, or to `failed` when the automatic tries are used up. A send that is still moving is left alone. Two of those events cannot start the same photo twice.

Cancel stops the live request and keeps the file. Remove deletes only the phone’s copy. It asks first when Drive has not confirmed the file. It does not call `trashFile`.

The “saved on this phone” line is shown only after the file is read back from the phone.

## Job folder metadata

A job folder can carry private Drive `appProperties`. Only this OAuth client can read the values it wrote. The keys are:

- `jobId` — one id for the job, shared by every phone. The phone that creates the folder writes it. A phone that syncs a folder which does not have one yet writes it too. The call is `files.update`.
- `status` — `active`, `archived`, or `hidden`. A missing status means active. Archived and hidden are different. Neither one moves or renames the folder.
- `uploadingAt` and `uploadingDevice` — a timestamp and this phone's device id while an upload is in progress. The queue stays on the phone. Another phone treats a marker newer than 15 minutes as a busy upload. The phone clears the marker when it finishes, and only if the device id is still its own.

Two phones can write a job id at the same moment. Each phone reads the folder again after its write and keeps the id that is stored. It keeps that stored id when it differs from the one it just proposed. The next sync reads the folder again, so both phones end on the id the folder holds.

`features.archiveHide` in `src/config/brand.ts` is the switch. Newland's file has it on. While it is off, the app does not write these keys, and the Jobs screen stays one list. Merge still prefers a `jobId` when a folder already has one.

These keys are separate from the `createdBy` stamp on uploaded files. `trashFile` still refuses every folder. See the delete safeguard below.

The upload marker is set before a file is sent and cleared when that send finishes or fails, in `src/lib/sendToDrive.ts`. A crash leaves the marker until it is older than 15 minutes. A marker failure does not fail the upload.

## Archive and hide

Archive and Hide are on Edit jobsite. Archive sets `status` to `archived`. Hide sets it to `hidden`. Restore and Unhide set it back to `active`. The only Drive change is that status value. The folder stays where it is. Files are not moved, renamed, or trashed. There is no "copy photos to Ready for Social Media" step.

While that save is in progress, only the tapped button shows it is working: “Archiving…”, “Hiding…”, “Restoring…”, or “Unhiding…”. The other button ignores taps and keeps its normal look. Each button is its own tap target. Offline, a busy upload, and a missing Drive connection still stop the change and show the same messages.

The Jobs screen lists active jobs. Archived jobs and hidden jobs are separate sections, closed until someone opens them. The job picker, the nearby pin, and photo matching use the active list, so a hidden or archived job is not offered for new photos.

The phone also stores the last status it confirmed, on the jobsite saved on the phone. Sync reads each folder's status and copies it:

- Archived and hidden jobs stay out of the active list. Sync does not put them back.
- A status changed on one phone shows on the other after Sync.
- If a status cannot be read, that job keeps the last status stored on the phone. The Jobs screen says so. The app does not guess that the job is active.

Archive, Hide, Restore, and Unhide need a connection, because the status is written to Drive. Offline, they stop and leave the job as it was.

They also stop while uploads for that job are still going. That means this phone's queue has a queued item for the job, or an upload that is actually in progress, or the folder's uploading marker is newer than 15 minutes. An `uploading` row left behind by a closed or hung app does not count, and neither does a failed or cancelled row. The message is: "Uploads are still going for this job. Try again when they finish."

Archive and Hide do not remove photos that are still queued. Those photos stay on the phone and still upload into that job's folder.

Signed-in people on the allowlist can use these actions. This does not add roles.

## Sign-in

Sign-in uses Google's implicit flow. The browser receives an access token in the page address. The app never exchanges a code, and it never uses a client secret. Because of that, there is no refresh token.

The token lasts about one hour. The app treats it as due five minutes early, and as expired one minute early.

Quiet renewal:

- It needs the saved Google account. That address is only a hint for Google. It is stored on the phone.
- On a normal browser it uses Google Identity Services with no prompt.
- On the iPhone Home Screen icon it redirects to Google and comes back, also with no prompt. A bounce back in under 20 seconds, with no token, counts as a failed quiet try.
- It waits while a recording is open, or while a note or form has unsaved text.
- A timer while the app is in the background does not start a renewal. Coming back to the app can.
- If the quiet try fails, or Drive was not granted, the person has to tap reconnect.
- Queued uploads stay queued until a renewal actually lands. Then they retry.

Testing mode at Google can still require a fresh grant about once a week. That is separate from the hourly token. See [GOOGLE_CLOUD.md](GOOGLE_CLOUD.md).

## Delete safeguard

**NEVER LOOSEN this rule.**

The app can move a file to Drive's trash. It cannot permanently delete, and it must not trash a folder or a file it did not create.

Every upload writes private Drive `appProperties`: `createdBy` is `newland-cam`, plus an app version and a source. Only this OAuth client can read the private values it wrote.

`trashFile` in `src/lib/drive.ts`:

1. Reads the file again, including its type and `appProperties`.
2. If that read fails, or the reply is incomplete, it stops. Nothing is trashed.
3. If the item is a folder, it stops.
4. If `createdBy` is not `newland-cam`, it stops.
5. Only then does it set `trashed` to true.

An older file from this app can receive the `createdBy` stamp only when its private properties already show this app's source, a full content hash, and a jobsite folder id. If that stamp fails, the file stays untrashed.

Do not skip the fresh read, do not trash folders, and do not trash from a filename guess.

## White-label point

`src/config/brand.ts` is how a company is customized. It holds the company name, app name, colors, the header photo and logo, the Home Screen icon, Drive folder names, photo tags, speech language, how far a GPS pin can sit from a jobsite, the Google scopes, and per-company switches such as `features.archiveHide`. Newland's Archive & Hide switch is on. Another company turns it on or off in that same file.

It does not hold email addresses. Those are the `VITE_ALLOWED_EMAILS` variable. See [GOOGLE_CLOUD.md](GOOGLE_CLOUD.md).

## Branding a new company

Change `src/config/brand.ts`. Put that company's files in `public/brand/`, the way Newland's files live in `public/brand/newland/`. Do not fork the repo. Home Screen icons are rebuilt with `npm run icons`.

The header is the bar at the top of Camera, Jobs, and Uploads. The photo is the back layer. The logo and the words are the front layer, at full opacity. The fade over the photo uses the app background, `--nc-bg`, which `src/main.tsx` sets from `colors.background`. `headerGradientStrength` sets the CSS variable `--nc-header-gradient` (0 to 1 becomes 0% to 100%).

| Field | What it is | If you leave it out |
| --- | --- | --- |
| `logo` | Transparent mark, a path inside `public/` | Name only, no mark |
| `appName` | Name next to the logo. The header shows it in lowercase. The Home Screen title keeps the capital letters. | `Cam` |
| `subtitle` | Small line under the name, letter-spaced | No subtitle |
| `headerImage` | Wide background photo, WebP | Plain plate, no photo |
| `headerImageFallback` | JPEG of that same photo, for an older browser | The WebP is used alone |
| `backgroundColor` | Color of the plate behind the photo | `var(--nc-bg)` |
| `accentPrimary` | Color of the name | `var(--nc-text)` |
| `accentSecondary` | Color of the subtitle | `var(--nc-muted)` |
| `headerGradientStrength` | How strongly the photo fades into the app background. `0` is clearer. `1` is heavier. | `0.85` |
| `headerHeight` | Height of the header below the notch, in pixels. The notch is added on top. | `104` |

Keep `backgroundColor` the same hex as `colors.background`. The fade reads `--nc-bg`, not a second guessed color. A blank `logo` or `headerImage` is the same as leaving it out.

The photo is anchored to the right and cropped with `object-fit: cover`. It is not stretched. Screen titles such as Jobs and Uploads stay under the header.

The Home Screen icon is separate from the header. `npm run icons` rebuilds it from `appIcon`. The square is flat. Newland uses `#11161c`, with the logo centered at about 55% of the width (560px on the 1024 icon). Corners are not drawn into the file. The phone rounds them. A blank `appIcon` keeps the gold camera, using `colors.background` and `colors.gold`.

| Field | What it is | If you leave it blank |
| --- | --- | --- |
| `appIcon` | Transparent logo for the icon. A path from the repo root, or from `public/` when the file lives there. | Gold camera icon |
| `iconBackgroundColor` | Solid color behind that logo. | `#11161c` |

iPhones cache the Home Screen icon. After the picture changes, delete the app from the Home Screen and add it again from Safari. Updating the site does not change an icon that is already on the phone.

Still fixed outside `brand.ts`, and still planned as per-client settings:

- Note types. They are the fixed list in `src/lib/jobName.ts` (site walk, measurements, client ask, scope change, progress).

Job types (Bathroom, Kitchen, Addition, ADU, Remodel) are also fixed in `src/lib/jobName.ts`. Moving those into `brand.ts` is not decided yet.
