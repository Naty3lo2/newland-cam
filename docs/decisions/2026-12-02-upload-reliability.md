# Upload reliability

Date: 2026-12-02

## Context

On the iPhone Home Screen app, a photo could sit on “Sending 2%” until the phone was reloaded in a way that cleared that row. The queue wrote `uploading` and `2%` before it talked to Google Drive. No request had a timeout. A hung send held the queue. Opening the app again did not put an `uploading` row back to `queued`, so the row stayed there. Archive and Hide treated that row as busy. Retry was only offered for failed rows.

The file bytes and the job, category, time, place, and note text were already stored in IndexedDB. Photo markup is not a feature in this repository. There is no markup field on the queued photo. The original file bytes are what the queue keeps.

## Decision

Progress stays at zero until Drive reports bytes sent. The screen says “Preparing upload” until then, then “Sending — XX%”. It does not show a percent before that.

Each attempt can be aborted. The file upload aborts when no new bytes arrive for 45 seconds, and when the attempt itself passes 5 minutes. A normal Drive request aborts after 45 seconds. The names are `stallMs`, `attemptMs`, and `requestMs`. The defaults live in `src/lib/uploadLimits.ts`. A company can set them on `upload` in `src/config/brand.ts`. The 5 minute cap is also the watchdog for a hang that is not the file upload itself. One stalled photo does not hold the rest of the queue past that cap.

A stall, a dropped connection, HTTP 429, and HTTP 5xx are tried again with the existing waits (5 seconds, then 15, then 45). The attempt count is saved on the phone. A restart does not start that count over. After the limit, the row says “Upload failed — Retry”. A manual Retry starts the count over. Sign-in expiry stops sending, leaves the rows queued, and says “Google Drive reconnection required”. The queue does not keep retrying while sign-in is still needed. Cancel stops the live request and keeps the photo. Remove deletes only the copy on the phone, after a confirm when Drive has not confirmed it, and it never calls `trashFile`.

On startup, when the app becomes visible, when the phone comes online, and on `pageshow`, an `uploading` row with no live attempt goes back to `queued`, or to `failed` if the automatic tries are used up. A live attempt is left alone. Those events share one recovery, and each photo has one in-flight send.

Every queued file keeps its id. That id is written on the Drive file next to the content hash and the job folder id. Before each send, the app looks for that id or that hash in the job. It does not match by file name. If Drive already has the file and the phone missed the confirmation, the row is marked as already there and is not uploaded again. The job and the category folder stay the ones on the row.

Archive and Hide no longer treat an orphaned `uploading` row as busy. A queued row still waits. Failed and cancelled rows do not block. Archive and Hide still do not move, rename, or delete the folder, and they do not drop queued photos.

IndexedDB stays at version 3. The upgrade function is the same as commit `cdcc75d`. `progressKnown` and `needsDriveAuth` are optional. `cancelled` is an extra status string.

The delete safeguard is unchanged. `trashFile` still refuses folders, unstamped files, and failed reads, and it only moves a file to trash. Folder structure is unchanged.

## Preview test tools

The preview site can pretend the next send fails. The send path calls `consultUploadTransport` in `src/lib/uploadTransfer.ts`, and only when `VITE_APP_ENV` is `preview`. It does not import `src/lib/faultInjection.ts`.

- Never answer: the request does not start. The attempt cap ends it, and the photo goes back to Retrying. The file stays on the phone.
- Stall after about 2%: bytes are reported, then the stall timer ends the attempt. With Shortened limits checked, that wait is 2 seconds, the whole attempt is 6 seconds, and one Drive request is 2 seconds. The live app stays at 45 seconds, 5 minutes, and 45 seconds.
- Expired sign-in: sending stops and the line is Google Drive reconnection required.
- Offline: the photo stays queued and retries.
- Drive gets the file, then the connection drops: the next try finds the file id and does not upload it again.

Production builds keep the long timers. The short timers apply only in a preview build, and only while that checkbox is on.

## Why

A percent has to mean bytes that moved. A hung request has to end, or one photo blocks the phone all day. The bytes have to stay on the phone until Drive has the file, including when the phone sleeps or the confirmation never arrives. The id on the Drive file is how the next try knows the first one landed.

## Check against the previous build

The database version is still 3. The upgrade function is the same as commit `cdcc75d`. Production still opens the database named by `brand.storageKey`. A preview build uses a different name, so it does not open the live queue. This environment’s Node 22 has no IndexedDB, and the test browser stand-in does not either. The compatibility test stores a new row with `structuredClone`, which is what IndexedDB does with a record, and reads it back using only the fields `cdcc75d` knew. Pull request CI checks out one commit, so the test keeps a copy of that upgrade instead of asking git for `cdcc75d`. Those fields round-trip. An old `uploading` row at 2% is recovered to `queued` and the bytes stay with it.

A `cancelled` row is still readable. The previous app does not send that status on its own. It only sends `queued`. The photo stays on the phone. Queued, failed, and finished rows are the same shape as before.

## What this does not prove

A real iPhone was not in this check. iOS can suspend a Home Screen app in ways a timer cannot see until the app is visible again. Recovery runs when it becomes visible, comes online, or is shown again. That is the path we can test here.
