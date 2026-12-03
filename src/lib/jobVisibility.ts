import type { Jobsite } from '../types'
import {
  isUploadBusy,
  parseJobStatus,
  type JobStatus,
  type ParsedFolderMeta,
  type RemoteJobFolder,
} from './jobFolderMeta'
import { mergeDriveJobsites } from './mergeJobsites'

export const UPLOADS_BUSY_MESSAGE = 'Uploads are still going for this job. Try again when they finish.'
export const OFFLINE_STATUS_MESSAGE =
  'You’re offline. Archive and hide are saved in Drive, so try again when you’re back online.'
export const STATUS_UNREAD_MESSAGE = 'Couldn’t read this job from Drive. It stays as it was.'
export const STATUS_UNSAVED_MESSAGE = 'Couldn’t save that in Drive. This job stays as it was.'
export const NOT_IN_DRIVE_MESSAGE = 'This job is not in Drive yet. Upload or sync once, then try again.'
export const SYNC_STATUS_UNREAD_MESSAGE =
  'Couldn’t read every job status from Drive. Those jobs stay as they were on this phone.'

type FolderRead = { ok: true; meta: ParsedFolderMeta } | { ok: false; reason: 'unknown' }

export type ChangeJobStatusResult = { ok: true; status: JobStatus } | { ok: false; message: string }

export function isActiveJob(job: { status?: JobStatus | null }, enabled: boolean): boolean {
  if (!enabled) return true
  return (job.status ?? 'active') === 'active'
}

/** Active jobs stay in the working list. Archived and hidden are separate. */
export function partitionJobs<T extends { status?: JobStatus | null }>(
  jobs: readonly T[],
  enabled: boolean,
): { active: T[]; archived: T[]; hidden: T[] } {
  if (!enabled) return { active: [...jobs], archived: [], hidden: [] }
  const active: T[] = []
  const archived: T[] = []
  const hidden: T[] = []
  for (const job of jobs) {
    if (job.status === 'archived') archived.push(job)
    else if (job.status === 'hidden') hidden.push(job)
    else active.push(job)
  }
  return { active, archived, hidden }
}

export function activeJobs<T extends { status?: JobStatus | null }>(jobs: readonly T[], enabled: boolean): T[] {
  return partitionJobs(jobs, enabled).active
}

/**
 * Copy a folder's status onto the matching job.
 * An unreadable status keeps the job's last status. A folder that is not in
 * this sync is left alone. While the switch is off, statuses are not applied.
 */
export function applyDriveStatuses<T extends { driveFolderId: string | null; status?: JobStatus }>(
  jobs: readonly T[],
  folders: readonly { id: string; appProperties?: Record<string, string> }[],
  enabled: boolean,
): { jobs: T[]; unread: number } {
  if (!enabled) return { jobs: jobs.map((job) => ({ ...job })), unread: 0 }
  const byFolder = new Map(folders.map((folder) => [folder.id, folder]))
  let unread = 0
  const next = jobs.map((job) => {
    if (!job.driveFolderId) return { ...job }
    const folder = byFolder.get(job.driveFolderId)
    if (!folder) return { ...job }
    const status = parseJobStatus(folder.appProperties)
    if (status === 'unknown') {
      unread += 1
      return { ...job }
    }
    return { ...job, status }
  })
  return { jobs: next, unread }
}

/** Merge Drive folders, then apply status when the switch is on. */
export function syncJobsFromFolders(
  local: readonly Jobsite[],
  folders: readonly RemoteJobFolder[],
  now: number,
  createId: () => string,
  enabled: boolean,
): { jobs: Jobsite[]; unread: number } {
  const merged = mergeDriveJobsites(local, folders, now, createId)
  return applyDriveStatuses(merged, folders, enabled)
}

/**
 * Write a job's status. Does not move, rename, or trash anything.
 * A failed read does not write. Offline and a busy upload do not write.
 * While the switch is off, this does not call Drive.
 */
export async function changeJobStatus(input: {
  enabled: boolean
  online: boolean
  job: { id: string; driveFolderId: string | null; status?: JobStatus }
  next: JobStatus
  uploads: readonly { jobsiteId: string | null; status: string; active?: boolean }[]
  now: number
  drive: {
    readJobFolder(folderId: string): Promise<FolderRead>
    writeJobStatus(folderId: string, status: JobStatus): Promise<JobStatus | 'unknown'>
  }
}): Promise<ChangeJobStatusResult> {
  if (!input.enabled) return { ok: false, message: '' }
  if (!input.online) return { ok: false, message: OFFLINE_STATUS_MESSAGE }
  if (!input.job.driveFolderId) return { ok: false, message: NOT_IN_DRIVE_MESSAGE }
  const read = await input.drive.readJobFolder(input.job.driveFolderId)
  if (!read.ok) return { ok: false, message: STATUS_UNREAD_MESSAGE }
  const busy = isUploadBusy(input.job, {
    uploads: input.uploads,
    marker: read.meta.marker,
    now: input.now,
  })
  if (busy) return { ok: false, message: UPLOADS_BUSY_MESSAGE }
  const written = await input.drive.writeJobStatus(input.job.driveFolderId, input.next)
  if (written !== input.next) return { ok: false, message: STATUS_UNSAVED_MESSAGE }
  return { ok: true, status: written }
}
