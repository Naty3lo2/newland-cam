import type { Tag } from './config/brand'

export type GpsSource = 'exif' | 'device' | 'none'
export type SuggestionSource = 'exif' | 'selected' | 'none'
export type UploadStatus = 'draft' | 'queued' | 'uploading' | 'done' | 'failed' | 'duplicate'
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
