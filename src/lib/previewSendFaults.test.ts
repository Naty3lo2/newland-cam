import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Jobsite, UploadMeta } from '../types'
import { decisionForFault } from './faultInjection'
import { uploadStatusLabel } from './format'
import { DriveAuthError, NetworkError, StalledError } from './queuePolicy'
import { resolveUploadLimits } from './uploadLimits'
import { UploadQueueController, type QueueDeps } from './uploadQueue'
import { fetchWithTimeout, sendBlobXhr } from './uploadTransfer'
import { registerUploadTransport, setShortenedUploadLimits, SHORTENED_UPLOAD_LIMITS } from './uploadTransport'

function meta(partial: Partial<UploadMeta> = {}): UploadMeta {
  return {
    id: 'photo-1',
    kind: 'photo',
    ingestMode: 'capture',
    status: 'queued',
    filename: '20240615-083045_abcdef12.jpg',
    mimeType: 'image/jpeg',
    contentHash: 'ab'.repeat(32),
    capturedAtLocal: '2024:06:15 08:30:45',
    capturedAtIso: '2024-06-15T14:30:45.000Z',
    latitude: 10.5,
    longitude: 20.25,
    gpsSource: 'exif',
    suggestionSource: 'selected',
    distanceMeters: null,
    hint: '',
    jobsiteId: 'job-1',
    jobsiteName: 'Example job',
    tag: 'Before',
    byteSize: 4,
    progress: 0,
    error: null,
    driveFileId: null,
    attempts: 0,
    retryAfter: null,
    createdAt: 1,
    batchId: 'batch',
    keepBlob: true,
    ...partial,
  }
}

class Memory {
  uploads = new Map<string, UploadMeta>()
  blobs = new Map<string, Blob>()
  jobs = new Map<string, Jobsite>()
  put(item: UploadMeta): void {
    this.uploads.set(item.id, { ...item })
  }
}

function queueFor(store: Memory, send: QueueDeps['send'], now = () => Date.now()): UploadQueueController {
  return new UploadQueueController({
    listUploads: async () => [...store.uploads.values()],
    putUpload: async (item) => store.put(item),
    getBlob: async (id) => store.blobs.get(id),
    deleteBlob: async (id) => {
      store.blobs.delete(id)
    },
    deleteUpload: async (id) => {
      store.uploads.delete(id)
      store.blobs.delete(id)
    },
    listJobsites: async () => [...store.jobs.values()],
    now,
    limits: () => resolveUploadLimits(),
    canSend: () => true,
    send,
    onUpdate: (item) => store.put(item),
    onRemoved: () => undefined,
    onAuthExpired: async () => false,
    scheduleRetry: () => undefined,
    confirmRemove: () => true,
  })
}

function ready(photo: UploadMeta): Memory {
  const store = new Memory()
  store.put(photo)
  store.blobs.set(photo.id, new Blob(['photo-bytes']))
  store.jobs.set('job-1', {
    id: 'job-1',
    name: 'Example job',
    address: '',
    latitude: null,
    longitude: null,
    driveFolderId: 'drive-job',
    driveFolderName: 'Example job',
    createdAt: 1,
    lastUsedAt: 1,
  })
  return store
}

function label(item: UploadMeta): string {
  return uploadStatusLabel({
    status: item.status,
    connected: true,
    online: true,
    error: item.error,
    progress: item.progress,
    retryAfter: item.retryAfter,
    progressKnown: item.progressKnown,
    needsDriveAuth: item.needsDriveAuth,
    attempts: item.attempts,
    now: Date.now(),
  })
}

class ProgressXhr {
  static sends = 0
  aborted = false
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  open() {}
  setRequestHeader() {}
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  send() {
    ProgressXhr.sends += 1
    this.upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 100 } as ProgressEvent)
  }
}

afterEach(() => {
  registerUploadTransport(null)
  setShortenedUploadLimits(false)
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('preview send faults', () => {
  it('keeps production timers when the preview checkbox is not in this build', () => {
    setShortenedUploadLimits(true)
    expect(resolveUploadLimits()).toMatchObject({ stallMs: 45_000, attemptMs: 5 * 60_000, requestMs: 45_000 })
    expect(resolveUploadLimits({ stallMs: 25 }).stallMs).toBe(25)
  })

  it('uses the short timers only in preview when the checkbox is on', () => {
    vi.stubEnv('VITE_APP_ENV', 'preview')
    setShortenedUploadLimits(true)
    expect(resolveUploadLimits()).toEqual(SHORTENED_UPLOAD_LIMITS)
    expect(resolveUploadLimits({ stallMs: 25 })).toMatchObject({ stallMs: 25, attemptMs: 6_000, requestMs: 2_000 })
    setShortenedUploadLimits(false)
    expect(resolveUploadLimits().stallMs).toBe(45_000)
  })

  it('never-answer waits for the attempt cap, then retries, and keeps the photo', async () => {
    vi.stubEnv('VITE_APP_ENV', 'preview')
    setShortenedUploadLimits(true)
    registerUploadTransport((event) => decisionForFault('never-answer', event))
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.useFakeTimers()
    const photo = meta()
    const store = ready(photo)
    const queue = queueFor(store, async () => {
      await fetchWithTimeout('https://upload.example/session', { method: 'POST', body: '{}' }, 2_000, () => new StalledError())
      return { driveFileId: 'no', duplicate: false }
    })
    const pending = queue.pump()
    await vi.advanceTimersByTimeAsync(SHORTENED_UPLOAD_LIMITS.attemptMs)
    await pending
    const row = store.uploads.get(photo.id)!
    expect(row.status).toBe('queued')
    expect(row.attempts).toBe(1)
    expect(label(row)).toBe('Retrying')
    expect(await store.blobs.get(photo.id)?.text()).toBe('photo-bytes')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(row.tag).toBe('Before')
    expect(row.jobsiteId).toBe('job-1')
  })

  it('expired sign-in stops the queue and keeps the photo queued', async () => {
    vi.stubEnv('VITE_APP_ENV', 'preview')
    registerUploadTransport((event) => decisionForFault('expired-401', event))
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const photo = meta()
    const store = ready(photo)
    const scheduled: number[] = []
    const queue = new UploadQueueController({
      listUploads: async () => [...store.uploads.values()],
      putUpload: async (item) => store.put(item),
      getBlob: async (id) => store.blobs.get(id),
      deleteBlob: async (id) => {
        store.blobs.delete(id)
      },
      deleteUpload: async () => undefined,
      listJobsites: async () => [...store.jobs.values()],
      now: () => 1_000,
      limits: () => resolveUploadLimits(),
      canSend: () => true,
      send: async () => {
        await fetchWithTimeout('https://upload.example/session', { method: 'POST' }, 2_000, () => new StalledError())
        return { driveFileId: 'no', duplicate: false }
      },
      onUpdate: (item) => store.put(item),
      onRemoved: () => undefined,
      onAuthExpired: async () => false,
      scheduleRetry: (wait) => scheduled.push(wait),
      confirmRemove: () => true,
    })
    await queue.pump()
    const row = store.uploads.get(photo.id)!
    expect(row.status).toBe('queued')
    expect(row.needsDriveAuth).toBe(true)
    expect(label(row)).toBe('Google Drive reconnection required')
    expect(row.error).toBe('Google Drive reconnection required')
    expect(await store.blobs.get(photo.id)?.text()).toBe('photo-bytes')
    expect(scheduled).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
    await expect(
      fetchWithTimeout('https://upload.example/session', { method: 'POST' }, 2_000, () => new StalledError()),
    ).rejects.toBeInstanceOf(DriveAuthError)
  })

  it('offline retries and keeps the photo', async () => {
    vi.stubEnv('VITE_APP_ENV', 'preview')
    registerUploadTransport((event) => decisionForFault('offline', event))
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const photo = meta()
    const store = ready(photo)
    const queue = queueFor(store, async () => {
      await fetchWithTimeout('https://upload.example/session', { method: 'POST' }, 2_000, () => new StalledError())
      return { driveFileId: 'no', duplicate: false }
    }, () => 5_000)
    await queue.pump()
    const row = store.uploads.get(photo.id)!
    expect(row.status).toBe('queued')
    expect(row.attempts).toBe(1)
    expect(row.retryAfter).toBe(10_000)
    expect(label(row)).toBe('Retrying')
    expect(await store.blobs.get(photo.id)?.text()).toBe('photo-bytes')
    expect(fetchSpy).not.toHaveBeenCalled()
    await expect(
      fetchWithTimeout('https://upload.example/session', { method: 'POST' }, 2_000, () => new StalledError()),
    ).rejects.toBeInstanceOf(NetworkError)
  })

  it('stalls after about 2% and the stall timer puts the photo back on the queue', async () => {
    vi.stubEnv('VITE_APP_ENV', 'preview')
    setShortenedUploadLimits(true)
    registerUploadTransport((event) => decisionForFault('stall-after-2pct', event))
    ProgressXhr.sends = 0
    vi.stubGlobal('XMLHttpRequest', ProgressXhr)
    vi.useFakeTimers()
    const photo = meta()
    const store = ready(photo)
    const seen: string[] = []
    const queue = new UploadQueueController({
      listUploads: async () => [...store.uploads.values()],
      putUpload: async (item) => store.put(item),
      getBlob: async (id) => store.blobs.get(id),
      deleteBlob: async (id) => {
        store.blobs.delete(id)
      },
      deleteUpload: async () => undefined,
      listJobsites: async () => [...store.jobs.values()],
      now: () => Date.now() + 10_000,
      limits: () => resolveUploadLimits(),
      canSend: () => true,
      send: async (_item, blob, _job, onProgress) => {
        await sendBlobXhr({
          method: 'PUT',
          url: 'https://upload.example/session',
          body: blob,
          headers: {},
          limits: resolveUploadLimits(),
          onProgress,
        })
        return { driveFileId: 'drive-file-1', duplicate: false }
      },
      onUpdate: (item) => {
        store.put(item)
        seen.push(label(item))
      },
      onRemoved: () => undefined,
      onAuthExpired: async () => false,
      scheduleRetry: () => undefined,
      confirmRemove: () => true,
    })
    const pending = queue.pump()
    await vi.advanceTimersByTimeAsync(SHORTENED_UPLOAD_LIMITS.stallMs)
    await pending
    const row = store.uploads.get(photo.id)!
    expect(ProgressXhr.sends).toBe(1)
    expect(row.status).toBe('queued')
    expect(row.attempts).toBe(1)
    expect(label(row)).toBe('Retrying')
    expect(await store.blobs.get(photo.id)?.text()).toBe('photo-bytes')
    expect(seen).toContain('Sending — 2%')
    expect(row.tag).toBe('Before')
    expect(row.jobsiteId).toBe('job-1')
  })

  it('a lost confirmation is marked already uploaded on the next try, without a second send', async () => {
    vi.stubEnv('VITE_APP_ENV', 'preview')
    registerUploadTransport((event) => decisionForFault('drop-after-accept', event))
    let accepted = false
    let sends = 0
    const photo = meta()
    const store = ready(photo)
    let now = 1_000
    const queue = queueFor(
      store,
      async (item) => {
        if (accepted && item.id === photo.id) return { driveFileId: 'drive-file-1', duplicate: true }
        sends += 1
        vi.stubGlobal(
          'XMLHttpRequest',
          class {
            status = 200
            responseText = '{"id":"drive-file-1"}'
            upload = { onprogress: null as ((event: ProgressEvent) => void) | null }
            onload: (() => void) | null = null
            onerror: (() => void) | null = null
            onabort: (() => void) | null = null
            open() {}
            setRequestHeader() {}
            abort() {
              this.onabort?.()
            }
            send() {
              this.onload?.()
            }
          },
        )
        try {
          await sendBlobXhr({
            method: 'PUT',
            url: 'https://upload.example/session',
            body: new Blob(['photo-bytes']),
            headers: {},
            limits: resolveUploadLimits({ stallMs: 60_000, attemptMs: 60_000, requestMs: 60_000 }),
            onProgress: () => undefined,
          })
        } catch (error) {
          accepted = true
          throw error
        }
        return { driveFileId: 'missing', duplicate: false }
      },
      () => now,
    )
    await expect(queue.pump()).resolves.toBeUndefined()
    expect(sends).toBe(1)
    expect(store.uploads.get(photo.id)?.status).toBe('queued')
    expect(await store.blobs.get(photo.id)?.text()).toBe('photo-bytes')
    expect(label(store.uploads.get(photo.id)!)).toBe('Retrying')
    now = 20_000
    registerUploadTransport((event) => decisionForFault('none', event))
    await queue.pump()
    expect(sends).toBe(1)
    expect(store.uploads.get(photo.id)?.status).toBe('duplicate')
    expect(store.uploads.get(photo.id)?.driveFileId).toBe('drive-file-1')
    expect(label(store.uploads.get(photo.id)!)).toBe('Already in this jobsite')
  })
})
