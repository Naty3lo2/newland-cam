import { normalizeName } from './normalize'

/**
 * Private Drive appProperties on a job folder. File uploads use a different
 * stamp (`createdBy` in driveMeta.ts). These keys never make a folder trashable.
 */
export const JOB_ID_KEY = 'jobId'
export const JOB_STATUS_KEY = 'status'
export const UPLOADING_AT_KEY = 'uploadingAt'
export const UPLOADING_DEVICE_KEY = 'uploadingDevice'

/** A marker older than this is ignored. Queues are per phone, so a stuck marker must expire. */
export const UPLOAD_MARKER_EXPIRY_MS = 15 * 60 * 1000

export const JOB_STATUSES = ['active', 'archived', 'hidden'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export type RemoteJobFolder = {
  id: string
  name: string
  appProperties?: Record<string, string>
}

export type UploadMarker = { at: string; deviceId: string; atMs: number }

export type ParsedFolderMeta = {
  jobId: string | null
  /** Missing status means the job is active. An unrecognized value is unknown. */
  status: JobStatus | 'unknown'
  marker: UploadMarker | null
}

export type StampJobIdResult =
  | { ok: true; jobId: string; outcome: 'existing' | 'stamped' | 'adopted' }
  | { ok: false; reason: 'unknown' }

/**
 * A queued row is still going out. An `uploading` row counts only while this
 * phone has a live attempt (`active !== false`). An orphaned uploading row,
 * a failed row, and a cancelled row do not block Archive or Hide.
 */
export function uploadBlocksArchive(item: { status: string; active?: boolean }): boolean {
  if (item.status === 'queued') return true
  if (item.status === 'uploading') return item.active !== false
  return false
}

export function isJobStatus(value: string): value is JobStatus {
  return (JOB_STATUSES as readonly string[]).includes(value)
}

/** A shared job id, or null when the folder has none we can trust. */
export function parseJobId(props: Record<string, string> | null | undefined): string | null {
  const value = props?.[JOB_ID_KEY]
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 80) return null
  for (const char of trimmed) {
    if ((char.codePointAt(0) ?? 0) < 32) return null
  }
  return trimmed
}

export function parseJobStatus(props: Record<string, string> | null | undefined): JobStatus | 'unknown' {
  const value = props?.[JOB_STATUS_KEY]?.trim() ?? ''
  if (!value) return 'active'
  if (isJobStatus(value)) return value
  return 'unknown'
}

export function parseUploadMarker(props: Record<string, string> | null | undefined): UploadMarker | null {
  const at = props?.[UPLOADING_AT_KEY]?.trim() ?? ''
  if (!at) return null
  const atMs = Date.parse(at)
  if (Number.isNaN(atMs)) return null
  return { at, deviceId: props?.[UPLOADING_DEVICE_KEY]?.trim() ?? '', atMs }
}

export function parseFolderMeta(props: Record<string, string> | null | undefined): ParsedFolderMeta {
  return {
    jobId: parseJobId(props),
    status: parseJobStatus(props),
    marker: parseUploadMarker(props),
  }
}

/** True while `atMs` is inside the expiry window. A clock slightly ahead still counts as fresh. */
export function isMarkerFresh(atMs: number, now: number, expiryMs = UPLOAD_MARKER_EXPIRY_MS): boolean {
  if (!Number.isFinite(atMs) || !Number.isFinite(now) || !Number.isFinite(expiryMs) || expiryMs < 0) return false
  const age = now - atMs
  if (age < 0) return true
  return age < expiryMs
}

/**
 * True when this phone still has a queued upload, or an uploading row that is
 * still a live attempt, or a remote marker is newer than the expiry.
 * An orphaned uploading row (`active: false`), a failed row, and a cancelled
 * row do not count. An unknown marker does not throw and does not, by itself, count as busy.
 */
export function isUploadBusy(
  job: { id: string },
  input: {
    uploads: readonly { jobsiteId: string | null; status: string; active?: boolean }[]
    marker: { atMs: number } | null | 'unknown'
    now: number
    expiryMs?: number
  },
): boolean {
  const localBusy = input.uploads.some((item) => item.jobsiteId === job.id && uploadBlocksArchive(item))
  if (localBusy) return true
  if (input.marker == null || input.marker === 'unknown') return false
  return isMarkerFresh(input.marker.atMs, input.now, input.expiryMs)
}

export function localJobIdForFolder(
  local: readonly { id: string; name: string; driveFolderId: string | null; driveFolderName?: string | null }[],
  folder: { id: string; name: string },
): string | null {
  const byFolder = local.find((job) => job.driveFolderId === folder.id)
  if (byFolder) return byFolder.id
  const folderName = normalizeName(folder.name)
  const byName = local.find(
    (job) =>
      normalizeName(job.name) === folderName ||
      (job.driveFolderName != null && normalizeName(job.driveFolderName) === folderName),
  )
  return byName?.id ?? null
}

/**
 * Stamp job folders that have no job id yet. A failed stamp leaves that
 * folder unchanged and does not stop the others. Drive auth errors still throw
 * so the caller can renew sign-in.
 */
export async function stampMissingJobIds(
  drive: { stampJobFolderId(folderId: string, proposedId: string): Promise<StampJobIdResult> },
  local: readonly { id: string; name: string; driveFolderId: string | null; driveFolderName?: string | null }[],
  folders: readonly RemoteJobFolder[],
  createId: () => string,
): Promise<RemoteJobFolder[]> {
  const next: RemoteJobFolder[] = []
  for (const folder of folders) {
    if (parseJobId(folder.appProperties)) {
      next.push(folder)
      continue
    }
    const proposed = localJobIdForFolder(local, folder) ?? createId()
    const stamped = await drive.stampJobFolderId(folder.id, proposed)
    if (!stamped.ok) {
      next.push(folder)
      continue
    }
    next.push({
      ...folder,
      appProperties: { ...(folder.appProperties ?? {}), [JOB_ID_KEY]: stamped.jobId },
    })
  }
  return next
}
