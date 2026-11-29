# Archive and hide use folder metadata

Date: 2026-11-28

## Context

Each phone invents its own job id. The Drive folder does not store one, so two phones cannot tell that they mean the same job. Archive and hide need a status on the job, and they need to leave the folder where it is. Upload queues live on each phone, so one phone cannot see that another phone still has photos waiting.

## Decision

Store the shared job data in private Drive `appProperties` on the job folder:

- `jobId`
- `status`: `active`, `archived`, or `hidden`
- `uploadingAt` and `uploadingDevice`

Archive and hide do not move folders. They do not rename folders. The files stay in the same Drive folder.

When two phones stamp a job id at the same time, each phone reads the folder again after its write and keeps the id that is present. A later sync reads that same id, so the phones agree. The code is `stampJobFolderId` in `src/lib/drive.ts` and the merge in `src/lib/mergeJobsites.ts`.

A pending upload on another phone shows up as a timestamped marker on the folder. Queues are per phone, so the marker is how the other phones can tell. A marker older than 15 minutes is ignored. `isUploadBusy` is also true when this phone's own queue has a pending or in-progress item for that job. The marker is set and cleared around the send in `src/lib/sendToDrive.ts`. A marker failure does not fail the upload. While the switch below is off, that code does not run.

The switch is `features.archiveHide` in `src/config/brand.ts`, and it is off. This change does not write the metadata and does not change the screens until that switch is on. A company turns it on in that file. There is no second copy of the repo.

The real access control is Google's test-user list and Drive sharing. An in-app role is a second check. See [GOOGLE_CLOUD.md](../GOOGLE_CLOUD.md) and [SECURITY.md](../SECURITY.md).

The file delete safeguard is unchanged. `trashFile` still refuses folders, unstamped files, and a failed read, and it only moves a file to trash.

## Why

The folder is the thing both phones can see. The queue is not. Status on the folder lets a later change hide or archive a job without moving it and without using trash.
