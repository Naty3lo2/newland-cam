import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Jobsite, UploadMeta } from '../types'
import type { DriveClient } from './drive'
import { NetworkError } from './queuePolicy'

vi.mock('./db', () => ({
  getSetting: vi.fn(async () => undefined),
  setSetting: vi.fn(async () => undefined),
  knownHash: vi.fn(async () => undefined),
  rememberHash: vi.fn(async () => undefined),
  getOrCreateDeviceId: vi.fn(async () => 'device-1'),
}))

import { sendToDrive } from './sendToDrive'

function meta(partial: Partial<UploadMeta> = {}): UploadMeta {
  return {
    id: 'photo-1',
    kind: 'photo',
    ingestMode: 'capture',
    status: 'uploading',
    filename: '20240615-083045_abcdef12.jpg',
    mimeType: 'image/jpeg',
    contentHash: 'cd'.repeat(32),
    capturedAtLocal: '2024:06:15 08:30:45',
    capturedAtIso: '2024-06-15T14:30:45.000Z',
    latitude: 10.5,
    longitude: 20.25,
    gpsSource: 'exif',
    suggestionSource: 'selected',
    distanceMeters: null,
    hint: '',
    jobsiteId: 'job-1',
    jobsiteName: '2026-11 Example Client - 100 Main St - Kitchen',
    tag: 'Before',
    byteSize: 8,
    progress: 0,
    error: null,
    driveFileId: null,
    attempts: 1,
    retryAfter: null,
    createdAt: 1,
    batchId: 'batch',
    keepBlob: true,
    ...partial,
  }
}

const jobsite: Jobsite = {
  id: 'job-1',
  name: '2026-11 Example Client - 100 Main St - Kitchen',
  address: '',
  latitude: null,
  longitude: null,
  driveFolderId: 'drive-job',
  driveFolderName: '2026-11 Example Client - 100 Main St - Kitchen',
  createdAt: 1,
  lastUsedAt: 1,
}

function fakeDrive() {
  let stored: { id: string; uploadId: string; hash: string; parent: string; tag: string } | null = null
  const uploads: UploadMeta[] = []
  const folders: string[] = []
  const drive = {
    ensureRoot: async () => 'root',
    ensureChild: async (_parent: string, name: string) => {
      folders.push(name)
      return `folder:${name}`
    },
    ensureJobFolder: async () => ({ folderId: 'drive-job', stamp: { ok: true, jobId: 'job-1', outcome: 'existing' } }),
    getFolder: async () => ({ id: 'drive-job', name: jobsite.name, trashed: false, mimeType: 'application/vnd.google-apps.folder' }),
    stampJobFolderId: async () => ({ ok: true, jobId: 'job-1', outcome: 'existing' }),
    findUploadedUploadId: async (uploadId: string) => (stored?.uploadId === uploadId ? stored.id : null),
    findUploadedHash: async (hash: string) => (stored?.hash === hash ? stored.id : null),
    migrateLegacyUntaggedFolder: async () => ({ status: 'unchanged' as const }),
    setUploadingMarker: async () => ({ ok: true as const, marker: null }),
    clearUploadingMarker: async () => ({ ok: true as const, marker: null }),
    upload: async (item: UploadMeta, _blob: Blob, parentId: string) => {
      uploads.push(item)
      stored = { id: 'drive-file-1', uploadId: item.id, hash: item.contentHash, parent: parentId, tag: item.tag }
      throw new NetworkError('Drive stored the file, then the connection dropped before confirmation.')
    },
    warning: { current: null },
  }
  return { drive: drive as unknown as DriveClient, uploads, folders, read: () => stored }
}

describe('send placement and lost confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('finds the file by upload id on the next try and does not upload it twice', async () => {
    const { drive, uploads, folders, read } = fakeDrive()
    const item = meta({ tag: 'Before' })
    const blob = new Blob(['photo-bytes'])
    await expect(sendToDrive(drive, item, blob, jobsite, () => undefined, async () => undefined)).rejects.toBeInstanceOf(NetworkError)
    expect(uploads).toHaveLength(1)
    expect(uploads[0]?.id).toBe(item.id)
    expect(uploads[0]?.tag).toBe('Before')
    expect(uploads[0]?.contentHash).toBe(item.contentHash)
    expect(uploads[0]?.capturedAtLocal).toBe(item.capturedAtLocal)
    expect(uploads[0]?.latitude).toBe(item.latitude)
    expect(read()?.parent).toBe('folder:Before')
    expect(folders).toContain('Before')

    const second = await sendToDrive(drive, item, blob, jobsite, () => undefined, async () => undefined)
    expect(second).toEqual({ driveFileId: 'drive-file-1', duplicate: true })
    expect(uploads).toHaveLength(1)
  })

  it('keeps a retried photo in its original category folder', async () => {
    const { drive, uploads, read } = fakeDrive()
    const item = meta({ id: 'photo-2', tag: 'Progress', contentHash: 'ef'.repeat(32) })
    await expect(
      sendToDrive(drive, item, new Blob(['other']), jobsite, () => undefined, async () => undefined),
    ).rejects.toBeInstanceOf(NetworkError)
    expect(read()?.parent).toBe('folder:Progress')
    expect(uploads[0]?.jobsiteId).toBe('job-1')
    const again = await sendToDrive(drive, item, new Blob(['other']), jobsite, () => undefined, async () => undefined)
    expect(again.duplicate).toBe(true)
    expect(uploads).toHaveLength(1)
  })
})
