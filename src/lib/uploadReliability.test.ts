import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import type { Jobsite, UploadMeta } from '../types'
import { driveFileMetadata } from './driveMeta'
import { DriveClient } from './drive'
import { pendingUploadCount, savedOnPhoneMessage, uploadStatusLabel } from './format'
import { changeJobStatus } from './jobVisibility'
import {
  CancelledError,
  DriveAuthError,
  DriveRequestError,
  NetworkError,
  StalledError,
  classifyUploadError,
} from './queuePolicy'
import { sendBlobXhr } from './uploadTransfer'
import { DEFAULT_UPLOAD_LIMITS, resolveUploadLimits } from './uploadLimits'
import {
  UploadQueueController,
  isRetryAllEligible,
  recoverInterruptedUpload,
  type QueueDeps,
  type SendOutcome,
} from './uploadQueue'

const PRESERVED = [
  'id',
  'kind',
  'filename',
  'mimeType',
  'contentHash',
  'capturedAtLocal',
  'capturedAtIso',
  'latitude',
  'longitude',
  'gpsSource',
  'jobsiteId',
  'jobsiteName',
  'tag',
  'hint',
] as const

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
    distanceMeters: 12,
    hint: 'Taken for the jobsite on the camera screen.',
    jobsiteId: 'job-1',
    jobsiteName: '2026-11 Example Client - 100 Main St - Kitchen',
    tag: 'Before',
    byteSize: 4,
    progress: 0,
    error: null,
    driveFileId: null,
    attempts: 0,
    retryAfter: null,
    createdAt: 1,
    batchId: 'batch-1',
    keepBlob: true,
    ...partial,
  }
}

function job(partial: Partial<Jobsite> = {}): Jobsite {
  return {
    id: 'job-1',
    name: '2026-11 Example Client - 100 Main St - Kitchen',
    address: '100 Main St',
    latitude: null,
    longitude: null,
    driveFolderId: 'drive-job',
    driveFolderName: '2026-11 Example Client - 100 Main St - Kitchen',
    createdAt: 1,
    lastUsedAt: 1,
    ...partial,
  }
}

function memory(seed: UploadMeta[] = []) {
  const uploads = new Map<string, UploadMeta>()
  const blobs = new Map<string, Blob>()
  const jobs = new Map<string, Jobsite>()
  for (const item of seed) uploads.set(item.id, { ...item })
  const events: string[] = []
  return {
    uploads,
    blobs,
    jobs,
    events,
    async listUploads() {
      return [...uploads.values()]
    },
    async putUpload(item: UploadMeta) {
      events.push(`put:${item.id}:${item.status}`)
      uploads.set(item.id, { ...item })
    },
    async getBlob(id: string) {
      return blobs.get(id)
    },
    async deleteBlob(id: string) {
      events.push(`blob-delete:${id}`)
      blobs.delete(id)
    },
    async deleteUpload(id: string) {
      events.push(`row-delete:${id}`)
      uploads.delete(id)
      blobs.delete(id)
    },
    async listJobsites() {
      return [...jobs.values()]
    },
  }
}

function controller(
  store: ReturnType<typeof memory>,
  overrides: Partial<QueueDeps> & { send: QueueDeps['send'] },
): UploadQueueController {
  return new UploadQueueController({
    listUploads: () => store.listUploads(),
    putUpload: (item) => store.putUpload(item),
    getBlob: (id) => store.getBlob(id),
    deleteBlob: (id) => store.deleteBlob(id),
    deleteUpload: (id) => store.deleteUpload(id),
    listJobsites: () => store.listJobsites(),
    now: () => Date.now(),
    limits: () => resolveUploadLimits({ attemptMs: 5_000, stallMs: 45_000, requestMs: 45_000 }),
    canSend: () => true,
    onUpdate: () => undefined,
    onRemoved: () => undefined,
    onAuthExpired: async () => false,
    scheduleRetry: () => undefined,
    confirmRemove: () => true,
    ...overrides,
  })
}

function sameFacts(actual: UploadMeta, expected: UploadMeta): void {
  for (const key of PRESERVED) expect(actual[key]).toEqual(expected[key])
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('upload labels', () => {
  it('never shows a percent before a real progress event', () => {
    const preparing = uploadStatusLabel({
      status: 'uploading',
      connected: true,
      online: true,
      error: null,
      progress: 0.02,
      retryAfter: null,
    })
    expect(preparing).toBe('Preparing upload')
    expect(preparing).not.toMatch(/%/)
    expect(
      uploadStatusLabel({
        status: 'uploading',
        connected: true,
        online: true,
        error: null,
        progress: 0,
        retryAfter: null,
        progressKnown: false,
      }),
    ).toBe('Preparing upload')
    expect(
      uploadStatusLabel({
        status: 'uploading',
        connected: true,
        online: true,
        error: null,
        progress: 0.4,
        retryAfter: null,
        progressKnown: true,
      }),
    ).toBe('Sending — 40%')
  })

  it('uses the agreed status lines', () => {
    const base = { error: null, progress: 0, retryAfter: null }
    expect(uploadStatusLabel({ ...base, status: 'queued', connected: false, online: true })).toMatch(/Waiting for connection/)
    expect(uploadStatusLabel({ ...base, status: 'queued', connected: false, online: true })).toMatch(/not connected/i)
    expect(uploadStatusLabel({ ...base, status: 'queued', connected: true, online: false })).toBe('Waiting for connection')
    expect(uploadStatusLabel({ ...base, status: 'queued', connected: true, online: true })).toBe('Queued')
    expect(uploadStatusLabel({ ...base, status: 'queued', connected: true, online: true, attempts: 1 })).toBe('Retrying')
    expect(uploadStatusLabel({ ...base, status: 'failed', connected: true, online: true })).toBe('Upload failed — Retry')
    expect(
      uploadStatusLabel({
        ...base,
        status: 'queued',
        connected: true,
        online: true,
        needsDriveAuth: true,
      }),
    ).toBe('Google Drive reconnection required')
    expect(uploadStatusLabel({ ...base, status: 'done', connected: true, online: true })).toBe('Uploaded successfully')
  })

  it('counts pending rows and skips finished ones', () => {
    expect(
      pendingUploadCount([
        { status: 'draft' },
        { status: 'queued' },
        { status: 'uploading' },
        { status: 'failed' },
        { status: 'cancelled' },
        { status: 'done' },
        { status: 'duplicate' },
      ]),
    ).toBe(5)
  })

  it('says saved on this phone only when every blob was read back', () => {
    expect(savedOnPhoneMessage('photos', 2, 2)).toMatch(/Saved 2 on this phone/)
    expect(savedOnPhoneMessage('photos', 1, 2)).toBeNull()
    expect(savedOnPhoneMessage('photos', 0, 1)).toBeNull()
    expect(savedOnPhoneMessage('note', 1, 1, 'Example job')).toMatch(/saved on this phone/i)
    expect(savedOnPhoneMessage('note', 0, 1, 'Example job')).toBeNull()
  })
})

describe('error classification', () => {
  const now = 1_000

  it('treats stall, network, 429, and 5xx as transient, and stops on auth', () => {
    for (const error of [new StalledError(), new NetworkError(), new DriveRequestError(429, 'busy'), new DriveRequestError(500, 'down')]) {
      const decision = classifyUploadError(error, 1, now)
      expect(decision.status).toBe('queued')
      expect(decision.retryAfter).toBe(now + 5_000)
      expect(decision.authExpired).toBe(false)
    }
    const auth = classifyUploadError(new DriveAuthError(), 1, now)
    expect(auth.status).toBe('queued')
    expect(auth.authExpired).toBe(true)
    expect(auth.retryAfter).toBeNull()
    expect(auth.attempts).toBe(0)
    expect(auth.error).toBe('Google Drive reconnection required')
    expect(auth.stop).toBe(true)
  })

  it('cancels without using an attempt, and fails a permanent error', () => {
    const cancelled = classifyUploadError(new CancelledError(), 2, now)
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.attempts).toBe(1)
    expect(cancelled.retryAfter).toBeNull()
    const denied = classifyUploadError(new DriveRequestError(403, 'nope'), 1, now)
    expect(denied.status).toBe('failed')
  })

  it('stops automatic retries after the existing limit', () => {
    const again = classifyUploadError(new StalledError(), 3, now)
    expect(again.status).toBe('queued')
    expect(again.attempts).toBe(3)
    const done = classifyUploadError(new StalledError(), 4, now)
    expect(done.status).toBe('failed')
    expect(done.attempts).toBe(4)
    expect(done.retryAfter).toBeNull()
  })
})

class FakeXHR {
  static latest: FakeXHR | null = null
  status = 0
  responseText = ''
  aborted = false
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  constructor() {
    FakeXHR.latest = this
  }
  open() {}
  setRequestHeader() {}
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  send() {}
}

function startedXhr(): FakeXHR {
  const xhr = FakeXHR.latest
  if (xhr == null) throw new Error('The upload request was not started.')
  return xhr
}

describe('timeouts', () => {
  it('reads the named limits from one place and lets a caller override them', () => {
    expect(DEFAULT_UPLOAD_LIMITS.stallMs).toBe(45_000)
    expect(DEFAULT_UPLOAD_LIMITS.attemptMs).toBe(5 * 60_000)
    expect(DEFAULT_UPLOAD_LIMITS.requestMs).toBe(45_000)
    expect(resolveUploadLimits().stallMs).toBe(45_000)
    expect(resolveUploadLimits({ stallMs: 25 }).stallMs).toBe(25)
    expect(resolveUploadLimits({ stallMs: 25 }).attemptMs).toBe(5 * 60_000)
  })

  it('aborts an XHR after 45s with no new bytes, and resets that timer when bytes move', async () => {
    vi.useFakeTimers()
    const limits = resolveUploadLimits({ stallMs: 45_000, attemptMs: 10 * 60_000, requestMs: 60_000 })
    FakeXHR.latest = null
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    const pending = sendBlobXhr({
      method: 'PUT',
      url: 'https://upload.example/session',
      body: new Blob(['hello']),
      headers: {},
      limits,
      onProgress: () => undefined,
    })
    const caught = pending.then(
      () => null,
      (error: unknown) => error,
    )
    const xhr = startedXhr()
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 10 } as ProgressEvent)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(xhr.aborted).toBe(false)
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 10 } as ProgressEvent)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(xhr.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(45_000)
    await expect(caught).resolves.toBeInstanceOf(StalledError)
    expect(xhr.aborted).toBe(true)
  })

  it('caps one XHR attempt at the overall limit', async () => {
    vi.useFakeTimers()
    const limits = resolveUploadLimits({ stallMs: 60_000, attemptMs: 5_000, requestMs: 60_000 })
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    const pending = sendBlobXhr({
      method: 'PUT',
      url: 'https://upload.example/session',
      body: new Blob(['hello']),
      headers: {},
      limits,
      onProgress: () => undefined,
    })
    const caught = pending.then(
      () => null,
      (error: unknown) => error,
    )
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(caught).resolves.toBeInstanceOf(StalledError)
  })

  it('times out a Drive fetch that never answers', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const drive = new DriveClient('token', { requestMs: 1_000, stallMs: 60_000, attemptMs: 60_000 })
    const pending = drive.getFolder('folder-1')
    const caught = pending.then(
      () => null,
      (error: unknown) => error,
    )
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(caught).resolves.toBeInstanceOf(StalledError)
  })
})

describe('orphan recovery', () => {
  it('puts an orphaned uploading row back on the queue and keeps the blob', async () => {
    const photo = meta({ status: 'uploading', progress: 0.02, attempts: 0 })
    const note = meta({
      id: 'note-1',
      kind: 'note',
      mimeType: 'text/plain',
      filename: 'note.txt',
      hint: 'Jobsite note',
      status: 'uploading',
      progress: 0.02,
      createdAt: 2,
    })
    const audio = meta({
      id: 'audio-1',
      kind: 'note',
      mimeType: 'audio/mp4',
      filename: 'note.m4a',
      hint: 'Voice recording',
      status: 'uploading',
      tag: 'Photos',
      createdAt: 3,
    })
    const store = memory([photo, note, audio])
    store.blobs.set(photo.id, new Blob([Uint8Array.from([1, 2, 3, 4])]))
    store.blobs.set(note.id, new Blob(['Check the beam']))
    store.blobs.set(audio.id, new Blob([Uint8Array.from([9, 8, 7])]))
    store.jobs.set('job-1', job())
    const queue = controller(store, {
      canSend: () => false,
      send: async () => {
        throw new Error('should not send while offline')
      },
    })
    await queue.recover()
    const saved = store.uploads.get(photo.id)!
    expect(saved.status).toBe('queued')
    expect(saved.progress).toBe(0)
    expect(saved.progressKnown).toBe(false)
    expect(saved.attempts).toBe(1)
    sameFacts(saved, photo)
    expect(new Uint8Array(await (await store.getBlob(photo.id))!.arrayBuffer())).toEqual(Uint8Array.from([1, 2, 3, 4]))
    expect(await (await store.getBlob(note.id))!.text()).toBe('Check the beam')
    expect((await store.getBlob(audio.id))!.size).toBe(3)
    expect(store.events.some((event) => event.startsWith('blob-delete'))).toBe(false)
  })

  it('does not interrupt an upload that is already in flight', async () => {
    const photo = meta()
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    store.jobs.set('job-1', job())
    let release: (value: SendOutcome) => void = () => undefined
    let sends = 0
    let started: () => void = () => undefined
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve
    })
    const queue = controller(store, {
      send: async (_item, _blob, _job, _progress, signal) => {
        sends += 1
        started()
        return await new Promise<SendOutcome>((resolve, reject) => {
          signal.addEventListener('abort', () => reject(new CancelledError()))
          release = resolve
        })
      },
    })
    const pumping = queue.pump()
    await startedPromise
    await queue.recover()
    expect(sends).toBe(1)
    expect(store.uploads.get(photo.id)?.status).toBe('uploading')
    release({ driveFileId: 'file-1', duplicate: false })
    await pumping
    expect(sends).toBe(1)
    expect(store.uploads.get(photo.id)?.status).toBe('done')
  })

  it('shares one recovery when several events fire together', async () => {
    const photo = meta({ status: 'uploading', progress: 0.02, attempts: 0 })
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    store.jobs.set('job-1', job())
    let sends = 0
    const queue = controller(store, {
      send: async () => {
        sends += 1
        return { driveFileId: 'file-1', duplicate: false }
      },
    })
    await Promise.all([queue.recover(), queue.recover(), queue.recover()])
    expect(sends).toBe(1)
    expect(store.uploads.get(photo.id)?.status).toBe('done')
  })

  it('keeps the attempt count across a restart and then stops', async () => {
    const photo = meta({ status: 'uploading', attempts: 2, progress: 0.02 })
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    store.jobs.set('job-1', job())
    let allow = false
    const first = controller(store, {
      canSend: () => allow,
      send: async () => {
        throw new StalledError()
      },
    })
    await first.recover()
    expect(store.uploads.get(photo.id)).toMatchObject({ status: 'queued', attempts: 3 })
    const restarted = controller(store, {
      canSend: () => allow,
      send: async () => {
        throw new StalledError()
      },
    })
    await restarted.recover()
    expect(store.uploads.get(photo.id)?.attempts).toBe(3)
    allow = true
    await restarted.pump()
    expect(store.uploads.get(photo.id)).toMatchObject({ status: 'failed', attempts: 4 })
    expect(await store.getBlob(photo.id)).toBeDefined()
  })

  it('fails an orphan that has already used its automatic tries', () => {
    const failed = recoverInterruptedUpload(meta({ status: 'uploading', attempts: 3 }), new Set())
    expect(failed.status).toBe('failed')
    expect(failed.attempts).toBe(4)
    const live = recoverInterruptedUpload(meta({ status: 'uploading', attempts: 0 }), new Set(['photo-1']))
    expect(live.status).toBe('uploading')
    expect(live.attempts).toBe(0)
  })
})

describe('queue behavior', () => {
  it('does not let one stalled photo block the next one', async () => {
    vi.useFakeTimers()
    const first = meta({ id: 'a', createdAt: 1 })
    const second = meta({ id: 'b', createdAt: 2, tag: 'After' })
    const store = memory([first, second])
    store.blobs.set('a', new Blob(['a']))
    store.blobs.set('b', new Blob(['b']))
    store.jobs.set('job-1', job())
    const order: string[] = []
    const queue = controller(store, {
      limits: () => resolveUploadLimits({ attemptMs: 50, stallMs: 45_000, requestMs: 45_000 }),
      now: () => Date.now(),
      send: (item, _blob, _job, _progress, signal) => {
        order.push(item.id)
        if (item.id === 'a') {
          return new Promise<SendOutcome>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new StalledError()))
          })
        }
        return Promise.resolve({ driveFileId: 'file-b', duplicate: false })
      },
    })
    const pending = queue.pump()
    await vi.advanceTimersByTimeAsync(50)
    await pending
    expect(order).toEqual(['a', 'b'])
    expect(store.uploads.get('a')?.status).not.toBe('uploading')
    expect(store.uploads.get('b')?.status).toBe('done')
    sameFacts(store.uploads.get('b')!, second)
  })

  it('stops sending when Drive needs a new sign-in and does not schedule a retry', async () => {
    const photo = meta()
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    store.jobs.set('job-1', job())
    const scheduled: number[] = []
    let renews = 0
    const queue = controller(store, {
      onAuthExpired: async () => {
        renews += 1
        return false
      },
      scheduleRetry: (wait) => scheduled.push(wait),
      send: async () => {
        throw new DriveAuthError()
      },
    })
    await queue.pump()
    expect(store.uploads.get(photo.id)).toMatchObject({
      status: 'queued',
      needsDriveAuth: true,
      error: 'Google Drive reconnection required',
    })
    expect(scheduled).toEqual([])
    expect(renews).toBe(1)
    await queue.pump()
    expect(renews).toBe(1)
    expect(await store.getBlob(photo.id)).toBeDefined()
  })

  it('marks a lost confirmation as a duplicate and does not upload it again', async () => {
    const photo = meta()
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    store.jobs.set('job-1', job())
    let now = 1_000
    let uploads = 0
    let stored: string | null = null
    const queue = controller(store, {
      now: () => now,
      send: async (item) => {
        if (stored === item.id) return { driveFileId: 'file-1', duplicate: true }
        uploads += 1
        stored = item.id
        throw new NetworkError('Drive received the file, then the connection dropped.')
      },
    })
    await queue.pump()
    expect(uploads).toBe(1)
    expect(store.uploads.get(photo.id)?.status).toBe('queued')
    expect(await store.getBlob(photo.id)).toBeDefined()
    sameFacts(store.uploads.get(photo.id)!, photo)
    now = 100_000
    await queue.pump()
    expect(uploads).toBe(1)
    expect(store.uploads.get(photo.id)?.status).toBe('duplicate')
    expect(store.uploads.get(photo.id)?.driveFileId).toBe('file-1')
    expect(store.events.indexOf(`put:${photo.id}:duplicate`)).toBeLessThan(store.events.indexOf(`blob-delete:${photo.id}`))
  })

  it('shows preparing and then a real percent, never 2% up front', async () => {
    const photo = meta()
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    store.jobs.set('job-1', job())
    const labels: string[] = []
    let tick = 1_000
    const queue = controller(store, {
      now: () => {
        tick += 1_000
        return tick
      },
      onUpdate: (item) => {
        labels.push(
          uploadStatusLabel({
            status: item.status,
            connected: true,
            online: true,
            error: item.error,
            progress: item.progress,
            retryAfter: item.retryAfter,
            progressKnown: item.progressKnown,
            needsDriveAuth: item.needsDriveAuth,
            attempts: item.attempts,
          }),
        )
      },
      send: async (_item, _blob, _job, onProgress) => {
        onProgress(0)
        onProgress(0.4)
        return { driveFileId: 'file-1', duplicate: false }
      },
    })
    await queue.pump()
    expect(labels).toContain('Preparing upload')
    expect(labels).toContain('Sending — 40%')
    expect(labels).toContain('Uploaded successfully')
    expect(labels.join(' ')).not.toContain('2%')
    expect(store.uploads.get(photo.id)?.progress).not.toBe(0.02)
  })

  it('keeps the blob when a send is cancelled', async () => {
    const photo = meta()
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['keep-me']))
    store.jobs.set('job-1', job())
    let started: () => void = () => undefined
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve
    })
    const queue = controller(store, {
      send: (_item, _blob, _job, _progress, signal) => {
        started()
        return new Promise<SendOutcome>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new CancelledError()))
        })
      },
    })
    const pumping = queue.pump()
    await startedPromise
    await queue.cancel(photo.id)
    await pumping
    expect(store.uploads.get(photo.id)?.status).toBe('cancelled')
    expect(await (await store.getBlob(photo.id))!.text()).toBe('keep-me')
    sameFacts(store.uploads.get(photo.id)!, photo)
    expect(store.events.some((event) => event.startsWith('blob-delete'))).toBe(false)
  })

  it('removes a local row without calling Drive', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const trash = vi.spyOn(DriveClient.prototype, 'trashFile')
    const photo = meta({ status: 'failed' })
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    let removed = ''
    const queue = controller(store, {
      onRemoved: (id) => {
        removed = id
      },
      send: async () => {
        throw new Error('remove must not send')
      },
    })
    await queue.remove(photo.id)
    expect(store.uploads.has(photo.id)).toBe(false)
    expect(store.blobs.has(photo.id)).toBe(false)
    expect(removed).toBe(photo.id)
    expect(trash).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(store.events.some((event) => event.includes('drive') || event.includes('trash'))).toBe(false)
  })

  it('leaves the row in place when removal is declined', async () => {
    const photo = meta({ status: 'queued' })
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    const queue = controller(store, {
      confirmRemove: () => false,
      send: async () => {
        throw new Error('should not send')
      },
    })
    await queue.remove(photo.id)
    expect(store.uploads.has(photo.id)).toBe(true)
    expect(await store.getBlob(photo.id)).toBeDefined()
  })

  it('retries only eligible rows and ignores extra taps', async () => {
    const failed = meta({ id: 'failed', status: 'failed', attempts: 4, createdAt: 1 })
    const cancelled = meta({ id: 'cancelled', status: 'cancelled', createdAt: 2, tag: 'Progress' })
    const waiting = meta({ id: 'waiting', status: 'queued', attempts: 2, createdAt: 3, tag: 'After' })
    const sending = meta({ id: 'sending', status: 'uploading', createdAt: 4 })
    const draft = meta({ id: 'draft', status: 'draft', createdAt: 5 })
    const done = meta({ id: 'done', status: 'done', createdAt: 6 })
    const store = memory([failed, cancelled, waiting, sending, draft, done])
    for (const item of [failed, cancelled, waiting]) store.blobs.set(item.id, new Blob([item.id]))
    store.jobs.set('job-1', job())
    const sent: string[] = []
    const queue = controller(store, {
      send: async (item) => {
        sent.push(item.id)
        return { driveFileId: `file-${item.id}`, duplicate: false }
      },
    })
    expect(isRetryAllEligible(sending, new Set())).toBe(false)
    expect(isRetryAllEligible(draft, new Set())).toBe(false)
    expect(isRetryAllEligible(done, new Set())).toBe(false)
    expect(isRetryAllEligible(failed, new Set(['failed']))).toBe(false)
    const first = queue.retryAll()
    const second = queue.retryAll()
    const third = queue.retryAll()
    await Promise.all([first, second, third])
    expect(sent.slice().sort()).toEqual(['cancelled', 'failed', 'waiting'])
    expect(store.uploads.get('sending')?.status).toBe('uploading')
    expect(store.uploads.get('draft')?.status).toBe('draft')
    expect(store.uploads.get('done')?.status).toBe('done')
    sameFacts(store.uploads.get('cancelled')!, cancelled)
  })

  it('ignores two more Retry taps while the first one is starting', async () => {
    const photo = meta({ status: 'failed', attempts: 4 })
    const store = memory([photo])
    store.blobs.set(photo.id, new Blob(['bytes']))
    store.jobs.set('job-1', job())
    let sends = 0
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let writes = 0
    const queue = controller(store, {
      putUpload: async (item) => {
        writes += 1
        if (writes === 1) await gate
        await store.putUpload(item)
      },
      send: async () => {
        sends += 1
        return { driveFileId: 'file-1', duplicate: false }
      },
    })
    const taps = Promise.all([queue.retry(photo.id), queue.retry(photo.id), queue.retry(photo.id)])
    release()
    await taps
    expect(sends).toBe(1)
    expect(store.uploads.get(photo.id)?.attempts).toBe(0)
  })
})

describe('archive and hide', () => {
  const drive = {
    async readJobFolder() {
      return { ok: true as const, meta: { jobId: 'job-1', status: 'active' as const, marker: null } }
    },
    async writeJobStatus(_folderId: string, status: 'active' | 'archived' | 'hidden') {
      return status
    },
  }

  it('does not treat a stalled orphan as busy and does not discard the queue', async () => {
    const orphan = [{ jobsiteId: 'job-1', status: 'uploading', active: false }]
    const before = orphan.map((item) => ({ ...item }))
    const result = await changeJobStatus({
      enabled: true,
      online: true,
      job: { id: 'job-1', driveFolderId: 'folder-1' },
      next: 'archived',
      uploads: orphan,
      now: Date.parse('2026-12-02T12:00:00.000Z'),
      drive,
    })
    expect(result).toEqual({ ok: true, status: 'archived' })
    expect(orphan).toEqual(before)
    const queued = [{ jobsiteId: 'job-1', status: 'queued' }]
    const blocked = await changeJobStatus({
      enabled: true,
      online: true,
      job: { id: 'job-1', driveFolderId: 'folder-1' },
      next: 'hidden',
      uploads: queued,
      now: Date.parse('2026-12-02T12:00:00.000Z'),
      drive,
    })
    expect(blocked.ok).toBe(false)
    expect(queued).toEqual([{ jobsiteId: 'job-1', status: 'queued' }])
  })

  it('still blocks a live upload, and ignores failed or cancelled rows', async () => {
    const live = await changeJobStatus({
      enabled: true,
      online: true,
      job: { id: 'job-1', driveFolderId: 'folder-1' },
      next: 'archived',
      uploads: [{ jobsiteId: 'job-1', status: 'uploading', active: true }],
      now: 1,
      drive,
    })
    expect(live.ok).toBe(false)
    for (const status of ['failed', 'cancelled', 'done'] as const) {
      const result = await changeJobStatus({
        enabled: true,
        online: true,
        job: { id: 'job-1', driveFolderId: 'folder-1' },
        next: 'hidden',
        uploads: [{ jobsiteId: 'job-1', status }],
        now: 1,
        drive,
      })
      expect(result).toEqual({ ok: true, status: 'hidden' })
    }
  })
})

describe('photo markup', () => {
  it('is not a stored field, so the original bytes are what retries keep', () => {
    const source = readFileSync(new URL('../types.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/markup|annotation|drawing/)
    const photo = meta()
    expect(photo).not.toHaveProperty('markup')
    const props = driveFileMetadata(photo, ['folder-before'], 'drive-job').appProperties as Record<string, string>
    expect(props.uploadId).toBe(photo.id)
    expect(props.contentHash).toBe(photo.contentHash)
    expect(props.jobsiteFolderId).toBe('drive-job')
    expect(props.tag).toBe('Before')
  })
})
