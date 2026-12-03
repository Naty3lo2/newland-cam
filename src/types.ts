import type { Tag } from './config/brand'
import type { JobStatus } from './lib/jobFolderMeta'

export type GpsSource = 'exif' | 'device' | 'none'
export type SuggestionSource = 'exif' | 'selected' | 'none'
export type UploadStatus = 'draft' | 'queued' | 'uploading' | 'done' | 'failed' | 'duplicate' | 'cancelled'
export type IngestMode = 'capture' | 'dump' | 'note'

export type Jobsite = {
  id: string
  name: string
  address: string
  latitude: number | null
  longitude: number | null
  driveFolderId: string | null
  driveFolderName: string | null
  driveWebViewLink?: string | null
  /**
   * Last status confirmed with Drive. Missing means active.
   * Screens ignore this while `features.archiveHide` is off.
   */
  status?: JobStatus
  createdAt: number
  lastUsedAt: number
}

export type UploadMeta = {
  id: string
  kind: 'photo' | 'note'
  ingestMode: IngestMode
  status: UploadStatus
  filename: string
  mimeType: string
  contentHash: string
  capturedAtLocal: string
  capturedAtIso: string | null
  latitude: number | null
  longitude: number | null
  gpsSource: GpsSource
  suggestionSource: SuggestionSource
  distanceMeters: number | null
  hint: string
  jobsiteId: string | null
  jobsiteName: string | null
  tag: Tag
  byteSize: number
  progress: number
  error: string | null
  driveFileId: string | null
  attempts: number
  retryAfter: number | null
  createdAt: number
  batchId: string
  keepBlob: boolean
  /**
   * True only after the upload reports real bytes sent.
   * Missing means the same as false, so an older row cannot show a fake percent.
   */
  progressKnown?: boolean
  /**
   * True when sending stopped because Google Drive needs a fresh sign-in.
   * The row stays queued and is not retried until sign-in works again.
   */
  needsDriveAuth?: boolean
}

export type SavedNote = {
  id: string
  jobsiteId: string
  jobsiteName: string
  filename: string
  noteTypeLabel: string | null
  text: string
  createdAt: number
}

export type JobsiteDraft = {
  id: string | null
  name: string
  address: string
  latitude: number | null
  longitude: number | null
}
