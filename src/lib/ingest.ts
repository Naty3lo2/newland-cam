import { brand, resolveTag } from '../config/brand'
import type { GpsSource, IngestMode, Jobsite, UploadMeta } from '../types'
import { readPhotoClock } from './exif'
import { buildNoteFilename, buildPhotoFilename, formatExifLocal, stampFromExifLocal } from './filename'
import { sha256Hex } from './hash'
import { noteFileText } from './driveMeta'
import { suggestJobsiteForPhoto } from './suggest'
import { uploadsByHash } from './db'

/**
 * Dump photos never inherit the phone's current GPS.
 * A capture with no EXIF can use the device location because it was just taken.
 */
export function photoGpsForIngest(
  mode: 'capture' | 'dump',
  exif: { latitude: number | null; longitude: number | null },
  device: { latitude: number; longitude: number } | null,
): { latitude: number | null; longitude: number | null; gpsSource: GpsSource } {
  if (exif.latitude != null && exif.longitude != null) {
    return { latitude: exif.latitude, longitude: exif.longitude, gpsSource: 'exif' }
  }
  if (mode === 'capture' && device) {
    return { latitude: device.latitude, longitude: device.longitude, gpsSource: 'device' }
  }
  return { latitude: null, longitude: null, gpsSource: 'none' }
}

export type BuiltUpload = {
  meta: UploadMeta
  blob: Blob
  skipped: 'duplicate' | 'failed-existing' | null
}

function createId(): string {
  return crypto.randomUUID()
}

export async function buildPhotoUpload(input: {
  file: File
  mode: 'capture' | 'dump'
  device: { latitude: number; longitude: number } | null
  jobsites: readonly Jobsite[]
  selected: Jobsite | null
  tag: string | null
  batchId: string
}): Promise<BuiltUpload> {
  const clock = await readPhotoClock(input.file)
  const hash = await sha256Hex(input.file)
  const fallback = new Date(input.file.lastModified || Date.now())
  const capturedAtLocal = clock.local ?? formatExifLocal(fallback)
  const stamp = stampFromExifLocal(clock.local, fallback)
  const located = photoGpsForIngest(input.mode, clock, input.device)
  const latitude = located.latitude
  const longitude = located.longitude
  const gpsSource = located.gpsSource

  const suggestion =
    input.mode === 'dump'
      ? suggestJobsiteForPhoto({
          latitude: gpsSource === 'exif' ? latitude : null,
          longitude: gpsSource === 'exif' ? longitude : null,
          gpsSource: gpsSource === 'exif' ? 'exif' : 'none',
          jobsites: input.jobsites,
          selectedJobsiteId: input.selected?.id ?? null,
        })
      : {
          jobsiteId: input.selected?.id ?? null,
          jobsiteName: input.selected?.name ?? null,
          distanceMeters: null,
          source: input.selected ? ('selected' as const) : ('none' as const),
          reason: input.selected
            ? 'Taken for the jobsite on the camera screen.'
            : 'Pick a jobsite before sending these photos.',
        }

  const tag = resolveTag(input.tag)
  const meta: UploadMeta = {
    id: createId(),
    kind: 'photo',
    ingestMode: input.mode,
    status: 'draft',
    filename: buildPhotoFilename(stamp, hash, input.file.name || 'photo.jpg', input.file.type || 'image/jpeg'),
    mimeType: input.file.type || 'image/jpeg',
    contentHash: hash,
    capturedAtLocal,
    capturedAtIso: clock.iso ?? (input.mode === 'capture' ? new Date().toISOString() : null),
    latitude,
    longitude,
    gpsSource,
    suggestionSource: suggestion.source,
    distanceMeters: suggestion.distanceMeters,
    hint: suggestion.reason,
    jobsiteId: suggestion.jobsiteId,
    jobsiteName: suggestion.jobsiteName,
    tag,
    byteSize: input.file.size,
    progress: 0,
    error: null,
    driveFileId: null,
    attempts: 0,
    retryAfter: null,
    createdAt: Date.now(),
    batchId: input.batchId,
    keepBlob: true,
  }

  const skipped = await skipReason(meta)
  return { meta, blob: input.file, skipped }
}

async function skipReason(meta: UploadMeta): Promise<BuiltUpload['skipped']> {
  if (!meta.jobsiteId) return null
  const existing = await uploadsByHash(meta.contentHash)
  const sameSite = existing.find((item) => item.jobsiteId === meta.jobsiteId)
  if (!sameSite) return null
  if (sameSite.status === 'failed') return 'failed-existing'
  return 'duplicate'
}

export async function buildNoteUpload(input: {
  text: string
  jobsite: Jobsite
}): Promise<BuiltUpload> {
  const now = new Date()
  const capturedAtLocal = formatExifLocal(now)
  const body = noteFileText({
    jobsiteName: input.jobsite.name,
    capturedAtLocal,
    text: input.text,
  })
  const blob = new Blob([body], { type: 'text/plain' })
  const hash = await sha256Hex(blob)
  const meta: UploadMeta = {
    id: createId(),
    kind: 'note',
    ingestMode: 'note' satisfies IngestMode,
    status: 'queued',
    filename: buildNoteFilename(stampFromLocal(now)),
    mimeType: 'text/plain',
    contentHash: hash,
    capturedAtLocal,
    capturedAtIso: now.toISOString(),
    latitude: null,
    longitude: null,
    gpsSource: 'none',
    suggestionSource: 'selected',
    distanceMeters: null,
    hint: 'Jobsite note',
    jobsiteId: input.jobsite.id,
    jobsiteName: input.jobsite.name,
    tag: brand.defaultTag,
    byteSize: blob.size,
    progress: 0,
    error: null,
    driveFileId: null,
    attempts: 0,
    retryAfter: null,
    createdAt: Date.now(),
    batchId: createId(),
    keepBlob: true,
  }
  return { meta, blob, skipped: null }
}

function stampFromLocal(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}
