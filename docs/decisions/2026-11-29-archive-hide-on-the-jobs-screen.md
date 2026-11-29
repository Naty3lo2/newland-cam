# Archive and hide on the Jobs screen

Date: 2026-11-29

## Context

A job folder can already store `active`, `archived`, or `hidden`. See [2026-11-28](2026-11-28-archive-hide-folder-metadata.md). The screens did not use that status yet. Two phones only share what is on the folder. If a status read fails, guessing "active" would put an archived job back in the working list.

## Decision

`features.archiveHide` is on in `src/config/brand.ts`. That file is Newland's company config. Another company changes the same line. There is no second copy of the repo.

Archive, Hide, Restore, and Unhide write only the status on the job folder. They do not move the folder, rename it, or trash anything. The phone also saves the last status it successfully read or wrote. Sync copies a status it can read. If a read fails, that job keeps its last status and the screen says so.

Those actions wait while this phone has a queued or in-progress upload for the job, or while another phone's uploading marker is newer than 15 minutes. They also wait while the phone is offline, because the new status has to be written to Drive. The marker is still set and cleared around the upload in `src/lib/sendToDrive.ts`. A marker failure does not fail the upload.

Signed-in people on the allowlist can use the actions. This does not add roles. Copying photos to Ready for Social Media is not part of this.

## Why

The folder is what the other phone can see after Sync. The copy on the phone exists so a failed read does not invent a new status. Ryan still signs off before merge, because this changes what the field user sees on a job.
