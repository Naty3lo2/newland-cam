import { afterEach, describe, expect, it, vi } from 'vitest'
import { brand } from '../config/brand'
import type { Jobsite } from '../types'
import { DriveAuthError } from './queuePolicy'
import { DriveClient } from './drive'
import {
  UPLOAD_MARKER_EXPIRY_MS,
  isMarkerFresh,
  isUploadBusy,
  stampMissingJobIds,
} from './jobFolderMeta'
import { mergeDriveJobsites, stableIdChanges } from './mergeJobsites'

const FOLDER_MIME = 'application/vnd.google-apps.folder'
const JOB_NAME = '2026-11 Example Client - 100 Main St - Kitchen'
const PHONE_A = 'phone-a-job1'
const PHONE_B = 'phone-b-job1'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

type Call = { method: string; url: string; body?: { appProperties?: Record<string, string | null>; name?: string } }

function mockDrive(options?: {
  store?: Record<string, Record<string, string>>
  failMetaReads?: boolean
  reject?: boolean
  unauthorized?: boolean
  raceWinner?: string
  children?: { id: string; name: string }[]
}) {
  const store = options?.store ?? {}
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (options?.reject) throw new TypeError('offline')
      const method = init?.method ?? 'GET'
      const href = String(url)
      const body = init?.body
        ? (JSON.parse(String(init.body)) as { name?: string; appProperties?: Record<string, string | null> })
        : undefined
      calls.push({ method, url: href, body })
      if (options?.unauthorized) return json({ error: 'auth' }, 401)
      if (method === 'POST') {
        store['folder-new'] = {}
        return json({ id: 'folder-new', name: body?.name ?? JOB_NAME })
      }
      if (method === 'GET' && href.includes('/files?')) {
        return json({
          files: (options?.children ?? []).map((folder) => ({
            id: folder.id,
            name: folder.name,
            mimeType: FOLDER_MIME,
            appProperties: store[folder.id] ?? {},
          })),
        })
      }
      const idMatch = href.match(/\/files\/([^?]+)/)
      const id = idMatch ? decodeURIComponent(idMatch[1]) : ''
      if (method === 'GET' && id) {
        if (options?.failMetaReads) return json({ error: 'unavailable' }, 500)
        return json({
          id,
          mimeType: FOLDER_MIME,
          trashed: false,
          appProperties: { ...(store[id] ?? {}) },
        })
      }
      if (method === 'PATCH' && id && body?.appProperties) {
        const props = { ...(store[id] ?? {}) }
        for (const [key, value] of Object.entries(body.appProperties)) {
          if (value == null) delete props[key]
          else props[key] = value
        }
        if (options?.raceWinner && Object.prototype.hasOwnProperty.call(body.appProperties, 'jobId')) {
          props.jobId = options.raceWinner
        }
        store[id] = props
        return json({ id, appProperties: props })
      }
      return json({}, 404)
    }),
  )
  return { store, calls }
}

function site(partial: Partial<Jobsite> & Pick<Jobsite, 'id' | 'name'>): Jobsite {
  return {
    address: '',
    latitude: null,
    longitude: null,
    driveFolderId: null,
    driveFolderName: null,
    createdAt: 1,
    lastUsedAt: 1,
    ...partial,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('job folder id', () => {
  it('turns Archive & Hide on for this company', () => {
    expect(brand.features.archiveHide).toBe(true)
  })

  it('stamps a new folder, then re-reads the id', async () => {
    const { store, calls } = mockDrive()
    const drive = new DriveClient('token')
    const created = await drive.ensureJobFolder('jobs-parent', JOB_NAME, PHONE_A)
    expect(created.folderId).toBe('folder-new')
    expect(created.stamp).toEqual({ ok: true, jobId: PHONE_A, outcome: 'stamped' })
    expect(store['folder-new']?.jobId).toBe(PHONE_A)
    const patches = calls.filter((call) => call.method === 'PATCH')
    expect(patches).toHaveLength(1)
    expect(patches[0]?.body).toEqual({ appProperties: { jobId: PHONE_A } })
    expect(calls.some((call) => call.method === 'POST')).toBe(true)
  })

  it('stamps an existing folder that has no job id', async () => {
    const { store, calls } = mockDrive({ store: { 'folder-old': {} } })
    const drive = new DriveClient('token')
    const stamped = await drive.stampJobFolderId('folder-old', PHONE_A)
    expect(stamped).toEqual({ ok: true, jobId: PHONE_A, outcome: 'stamped' })
    expect(store['folder-old']?.jobId).toBe(PHONE_A)
    expect(calls.map((call) => call.method)).toEqual(['GET', 'PATCH', 'GET'])
  })

  it('does not overwrite a job id that is already on the folder', async () => {
    const { calls } = mockDrive({ store: { 'folder-old': { jobId: PHONE_A } } })
    const drive = new DriveClient('token')
    const stamped = await drive.stampJobFolderId('folder-old', PHONE_B)
    expect(stamped).toEqual({ ok: true, jobId: PHONE_A, outcome: 'existing' })
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('re-reads after a race and keeps the id Drive stored', async () => {
    const { store } = mockDrive({ store: { 'folder-old': {} }, raceWinner: PHONE_B })
    const drive = new DriveClient('token')
    const stamped = await drive.stampJobFolderId('folder-old', PHONE_A)
    expect(stamped).toEqual({ ok: true, jobId: PHONE_B, outcome: 'adopted' })
    expect(store['folder-old']?.jobId).toBe(PHONE_B)
  })

  it('two phones agree on the Drive job id', () => {
    const folder = { id: 'drive-1', name: JOB_NAME, appProperties: { jobId: PHONE_A } }
    const phoneA = [site({ id: PHONE_B, name: JOB_NAME, latitude: 10, longitude: 20, address: '100 Main St' })]
    const phoneB = [site({ id: 'other-phone', name: JOB_NAME, driveFolderId: 'drive-1', latitude: 10, longitude: 20 })]
    const mergedA = mergeDriveJobsites(phoneA, [folder], 50, () => 'unused-a')
    const mergedB = mergeDriveJobsites(phoneB, [folder], 50, () => 'unused-b')
    expect(mergedA[0]?.id).toBe(PHONE_A)
    expect(mergedB[0]?.id).toBe(PHONE_A)
    expect(mergedA[0]?.id).toBe(mergedB[0]?.id)
    expect(mergedA[0]?.latitude).toBe(10)
    expect(mergedA[0]?.address).toBe('100 Main St')
    expect(stableIdChanges(phoneA, mergedA)).toEqual([{ from: PHONE_B, to: PHONE_A }])
    expect(stableIdChanges(phoneB, mergedB)).toEqual([{ from: 'other-phone', to: PHONE_A }])
    const fresh = mergeDriveJobsites([], [folder], 50, () => 'unused-c')
    expect(fresh[0]?.id).toBe(PHONE_A)
  })

  it('leaves a local id alone when the folder has no job id', () => {
    const local = [site({ id: 'local-job', name: 'River Warehouse', latitude: 1, longitude: 2 })]
    const merged = mergeDriveJobsites(local, [{ id: 'drive-1', name: 'river warehouse' }], 50, () => 'new-id')
    expect(merged).toHaveLength(1)
    expect(merged[0]?.id).toBe('local-job')
    expect(merged[0]?.latitude).toBe(1)
    expect(stableIdChanges(local, merged)).toEqual([])
  })

  it('proposes the local id for an unstamped folder and skips folders that already have one', async () => {
    const proposed: string[] = []
    const stamped = await stampMissingJobIds(
      {
        async stampJobFolderId(_folderId: string, proposedId: string) {
          proposed.push(proposedId)
          return { ok: true, jobId: proposedId, outcome: 'stamped' }
        },
      },
      [{ id: 'local-job', name: 'Kitchen', driveFolderId: null }],
      [
        { id: 'drive-new', name: 'Kitchen' },
        { id: 'drive-old', name: 'Shop', appProperties: { jobId: 'already-set' } },
      ],
      () => 'fresh-id',
    )
    expect(proposed).toEqual(['local-job'])
    expect(stamped[0]?.appProperties?.jobId).toBe('local-job')
    expect(stamped[1]?.appProperties?.jobId).toBe('already-set')
  })

  it('keeps going when one folder cannot be stamped', async () => {
    const stamped = await stampMissingJobIds(
      {
        async stampJobFolderId() {
          return { ok: false, reason: 'unknown' }
        },
      },
      [],
      [{ id: 'drive-1', name: 'Kitchen' }],
      () => 'fresh-id',
    )
    expect(stamped[0]?.appProperties).toBeUndefined()
  })
})

describe('job status', () => {
  it('reads and writes active, archived, and hidden as separate values', async () => {
    const { store, calls } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A } } })
    const drive = new DriveClient('token')
    expect(await drive.readJobStatus('folder-1')).toBe('active')
    expect(await drive.writeJobStatus('folder-1', 'archived')).toBe('archived')
    expect(await drive.readJobStatus('folder-1')).toBe('archived')
    expect(await drive.writeJobStatus('folder-1', 'hidden')).toBe('hidden')
    expect(await drive.readJobStatus('folder-1')).toBe('hidden')
    expect(store['folder-1']).toEqual({ jobId: PHONE_A, status: 'hidden' })
    const patches = calls.filter((call) => call.method === 'PATCH').map((call) => call.body)
    expect(patches).toEqual([{ appProperties: { status: 'archived' } }, { appProperties: { status: 'hidden' } }])
  })
})

describe('uploading marker', () => {
  it('sets and clears a timestamp for this device, and lets an old marker expire', async () => {
    const now = Date.parse('2026-11-28T18:00:00.000Z')
    const { store, calls } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A } } })
    const drive = new DriveClient('token')
    const set = await drive.setUploadingMarker('folder-1', 'device-a', now)
    expect(set.ok).toBe(true)
    expect(store['folder-1']?.uploadingDevice).toBe('device-a')
    expect(store['folder-1']?.uploadingAt).toBe(new Date(now).toISOString())
    expect(store['folder-1']?.jobId).toBe(PHONE_A)

    const kept = await drive.setUploadingMarker('folder-1', 'device-b', now + 1_000)
    expect(kept).toEqual({
      ok: true,
      marker: { at: new Date(now).toISOString(), deviceId: 'device-a', atMs: now },
    })
    expect(store['folder-1']?.uploadingDevice).toBe('device-a')

    await drive.clearUploadingMarker('folder-1', 'device-b')
    expect(store['folder-1']?.uploadingAt).toBe(new Date(now).toISOString())
    const cleared = await drive.clearUploadingMarker('folder-1', 'device-a')
    expect(cleared).toEqual({ ok: true, marker: null })
    expect(store['folder-1']?.uploadingAt).toBeUndefined()
    expect(store['folder-1']?.uploadingDevice).toBeUndefined()
    expect(store['folder-1']?.jobId).toBe(PHONE_A)

    const clearPatch = calls.filter((call) => call.method === 'PATCH').at(-1)
    expect(clearPatch?.body).toEqual({ appProperties: { uploadingAt: null, uploadingDevice: null } })

    expect(isMarkerFresh(now - UPLOAD_MARKER_EXPIRY_MS, now)).toBe(false)
    expect(isMarkerFresh(now - UPLOAD_MARKER_EXPIRY_MS + 1, now)).toBe(true)
    expect(isMarkerFresh(now - 1_000, now, 500)).toBe(false)
  })

  it('is busy for this phone queue or a fresh remote marker', () => {
    const now = Date.parse('2026-11-28T18:00:00.000Z')
    const job = { id: PHONE_A }
    const fresh = { atMs: now - 1_000 }
    const expired = { atMs: now - UPLOAD_MARKER_EXPIRY_MS }
    expect(isUploadBusy(job, { uploads: [{ jobsiteId: PHONE_A, status: 'queued' }], marker: null, now })).toBe(true)
    expect(isUploadBusy(job, { uploads: [{ jobsiteId: PHONE_A, status: 'uploading' }], marker: expired, now })).toBe(true)
    expect(isUploadBusy(job, { uploads: [{ jobsiteId: PHONE_A, status: 'done' }], marker: fresh, now })).toBe(true)
    expect(isUploadBusy(job, { uploads: [{ jobsiteId: PHONE_A, status: 'done' }], marker: expired, now })).toBe(false)
    expect(isUploadBusy(job, { uploads: [{ jobsiteId: 'other-job', status: 'queued' }], marker: null, now })).toBe(false)
    expect(isUploadBusy(job, { uploads: [{ jobsiteId: PHONE_A, status: 'failed' }], marker: null, now })).toBe(false)
    expect(isUploadBusy(job, { uploads: [{ jobsiteId: PHONE_A, status: 'draft' }], marker: null, now })).toBe(false)
    expect(isUploadBusy(job, { uploads: [], marker: fresh, now, expiryMs: 500 })).toBe(false)
    expect(isUploadBusy(job, { uploads: [], marker: fresh, now, expiryMs: 60_000 })).toBe(true)
    expect(isUploadBusy(job, { uploads: [], marker: 'unknown', now })).toBe(false)
    expect(isUploadBusy(job, { uploads: [{ jobsiteId: PHONE_A, status: 'uploading' }], marker: 'unknown', now })).toBe(true)
  })
})

describe('failed Drive reads', () => {
  it('treats a failed read as unknown and does not write', async () => {
    const { calls } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A } }, failMetaReads: true })
    const drive = new DriveClient('token')
    await expect(drive.stampJobFolderId('folder-1', PHONE_B)).resolves.toEqual({ ok: false, reason: 'unknown' })
    await expect(drive.readJobStatus('folder-1')).resolves.toBe('unknown')
    await expect(drive.writeJobStatus('folder-1', 'archived')).resolves.toBe('unknown')
    await expect(drive.setUploadingMarker('folder-1', 'device-a', 1)).resolves.toEqual({ ok: false, reason: 'unknown' })
    await expect(drive.clearUploadingMarker('folder-1', 'device-a')).resolves.toEqual({ ok: false, reason: 'unknown' })
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('treats a network failure as unknown and does not throw', async () => {
    mockDrive({ reject: true })
    const drive = new DriveClient('token')
    await expect(drive.readJobFolder('folder-1')).resolves.toEqual({ ok: false, reason: 'unknown' })
    await expect(drive.stampJobFolderId('folder-1', PHONE_A)).resolves.toEqual({ ok: false, reason: 'unknown' })
  })

  it('still reports an expired sign-in', async () => {
    mockDrive({ unauthorized: true })
    const drive = new DriveClient('token')
    await expect(drive.stampJobFolderId('folder-1', PHONE_A)).rejects.toBeInstanceOf(DriveAuthError)
  })
})
