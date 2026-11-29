import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Jobsite } from '../types'
import { DriveClient } from './drive'
import { UPLOAD_MARKER_EXPIRY_MS } from './jobFolderMeta'
import { mergeDriveJobsites } from './mergeJobsites'
import {
  OFFLINE_STATUS_MESSAGE,
  STATUS_UNREAD_MESSAGE,
  UPLOADS_BUSY_MESSAGE,
  activeJobs,
  changeJobStatus,
  partitionJobs,
  syncJobsFromFolders,
} from './jobVisibility'

const FOLDER_MIME = 'application/vnd.google-apps.folder'
const JOB_NAME = '2026-11 Example Client - 100 Main St - Kitchen'
const BATH_NAME = '2026-11 Example Client - 200 Oak Ave - Bathroom'
const PHONE_A = 'phone-a-job1'
const NOW = Date.parse('2026-11-29T16:00:00.000Z')

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

type Call = { method: string; url: string; body?: { appProperties?: Record<string, string | null>; name?: string; trashed?: boolean } }

function mockDrive(options?: { store?: Record<string, Record<string, string>>; reject?: boolean }) {
  const store = options?.store ?? {}
  const names: Record<string, string> = { 'folder-1': JOB_NAME, 'folder-2': BATH_NAME }
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (options?.reject) throw new TypeError('offline')
      const method = init?.method ?? 'GET'
      const href = String(url)
      const body = init?.body
        ? (JSON.parse(String(init.body)) as { name?: string; trashed?: boolean; appProperties?: Record<string, string | null> })
        : undefined
      calls.push({ method, url: href, body })
      if (method === 'GET' && href.includes('/files?')) {
        return json({
          files: Object.keys(store).map((id) => ({
            id,
            name: names[id] ?? JOB_NAME,
            mimeType: FOLDER_MIME,
            appProperties: store[id] ?? {},
          })),
        })
      }
      const idMatch = href.match(/\/files\/([^?]+)/)
      const id = idMatch ? decodeURIComponent(idMatch[1]) : ''
      if (method === 'GET' && id) {
        return json({
          id,
          name: names[id] ?? JOB_NAME,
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
        store[id] = props
        if (body.name) names[id] = body.name
        return json({ id, name: names[id], appProperties: props })
      }
      return json({}, 404)
    }),
  )
  return { store, names, calls }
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

function foldersFrom(store: Record<string, Record<string, string>>, names: Record<string, string>) {
  return Object.keys(store).map((id) => ({
    id,
    name: names[id] ?? JOB_NAME,
    appProperties: { ...store[id] },
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('archive and hide', () => {
  it('archives a job out of the active list and leaves the folder untouched', async () => {
    const { store, names, calls } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A } } })
    const drive = new DriveClient('token')
    const job = site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', driveFolderName: JOB_NAME })
    const result = await changeJobStatus({
      enabled: true,
      online: true,
      job,
      next: 'archived',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(result).toEqual({ ok: true, status: 'archived' })
    const jobs = [{ ...job, status: 'archived' as const }]
    expect(partitionJobs(jobs, true).active).toEqual([])
    expect(partitionJobs(jobs, true).archived.map((item) => item.id)).toEqual([PHONE_A])
    expect(partitionJobs(jobs, true).hidden).toEqual([])
    expect(store['folder-1']).toEqual({ jobId: PHONE_A, status: 'archived' })
    expect(names['folder-1']).toBe(JOB_NAME)
    const patches = calls.filter((call) => call.method === 'PATCH')
    expect(patches).toHaveLength(1)
    expect(patches[0]?.body).toEqual({ appProperties: { status: 'archived' } })
    expect(calls.some((call) => call.method === 'POST' || call.body?.name || call.body?.trashed)).toBe(false)
  })

  it('restores an archived job to the active list', async () => {
    const { store, names } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A, status: 'archived' } } })
    const drive = new DriveClient('token')
    const job = site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'archived' })
    const result = await changeJobStatus({
      enabled: true,
      online: true,
      job,
      next: 'active',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(result).toEqual({ ok: true, status: 'active' })
    expect(store['folder-1']?.status).toBe('active')
    expect(names['folder-1']).toBe(JOB_NAME)
    const restored = [{ ...job, status: 'active' as const }]
    expect(partitionJobs(restored, true).active.map((item) => item.id)).toEqual([PHONE_A])
    expect(partitionJobs(restored, true).archived).toEqual([])
  })

  it('hides and unhides without treating hide as archive', async () => {
    const { store } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A, status: 'archived' } } })
    const drive = new DriveClient('token')
    const archived = site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'archived' })
    const hidden = await changeJobStatus({
      enabled: true,
      online: true,
      job: archived,
      next: 'hidden',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(hidden).toEqual({ ok: true, status: 'hidden' })
    expect(store['folder-1']).toEqual({ jobId: PHONE_A, status: 'hidden' })
    const hiddenJobs = [{ ...archived, status: 'hidden' as const }]
    expect(partitionJobs(hiddenJobs, true).archived).toEqual([])
    expect(partitionJobs(hiddenJobs, true).hidden.map((item) => item.id)).toEqual([PHONE_A])
    expect(partitionJobs(hiddenJobs, true).active).toEqual([])

    const unhidden = await changeJobStatus({
      enabled: true,
      online: true,
      job: hiddenJobs[0]!,
      next: 'active',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(unhidden).toEqual({ ok: true, status: 'active' })
    expect(store['folder-1']?.status).toBe('active')
    expect(partitionJobs([{ ...archived, status: 'active' as const }], true).active).toHaveLength(1)
    expect(partitionJobs([{ ...archived, status: 'active' as const }], true).hidden).toEqual([])
  })
})

describe('sync status across phones', () => {
  it('keeps archive and hide in step after each phone syncs', async () => {
    const { store, names } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A, status: 'active' } } })
    const drive = new DriveClient('token')
    const phoneA = [site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'active', latitude: 10, longitude: 20 })]
    const phoneB = [site({ id: 'phone-b-local', name: JOB_NAME, driveFolderId: 'folder-1', status: 'active', address: '100 Main St' })]

    const archived = await changeJobStatus({
      enabled: true,
      online: true,
      job: phoneA[0]!,
      next: 'archived',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(archived.ok).toBe(true)
    const remote = foldersFrom(store, names)
    const syncedA = syncJobsFromFolders([{ ...phoneA[0]!, status: 'archived' }], remote, NOW, () => 'unused-a', true)
    const syncedB = syncJobsFromFolders(phoneB, remote, NOW, () => 'unused-b', true)
    expect(syncedA.jobs[0]?.id).toBe(PHONE_A)
    expect(syncedB.jobs[0]?.id).toBe(PHONE_A)
    expect(syncedB.jobs[0]?.address).toBe('100 Main St')
    expect(partitionJobs(syncedA.jobs, true).active).toEqual([])
    expect(partitionJobs(syncedB.jobs, true).active).toEqual([])
    expect(partitionJobs(syncedB.jobs, true).archived.map((job) => job.id)).toEqual([PHONE_A])
    expect(partitionJobs(syncedB.jobs, true).hidden).toEqual([])

    const restored = await changeJobStatus({
      enabled: true,
      online: true,
      job: { ...phoneA[0]!, status: 'archived' },
      next: 'active',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(restored.ok).toBe(true)
    const afterRestore = syncJobsFromFolders(syncedB.jobs, foldersFrom(store, names), NOW, () => 'unused-c', true)
    expect(partitionJobs(afterRestore.jobs, true).active.map((job) => job.id)).toEqual([PHONE_A])
    expect(partitionJobs(afterRestore.jobs, true).archived).toEqual([])

    await changeJobStatus({
      enabled: true,
      online: true,
      job: { ...phoneA[0]!, status: 'active' },
      next: 'hidden',
      uploads: [],
      now: NOW,
      drive,
    })
    const afterHide = syncJobsFromFolders(afterRestore.jobs, foldersFrom(store, names), NOW, () => 'unused-d', true)
    expect(partitionJobs(afterHide.jobs, true).active).toEqual([])
    expect(partitionJobs(afterHide.jobs, true).hidden.map((job) => job.id)).toEqual([PHONE_A])
    expect(partitionJobs(afterHide.jobs, true).archived).toEqual([])
  })

  it('does not put an archived or hidden job back in the active list', () => {
    const archivedFolder = {
      id: 'folder-1',
      name: JOB_NAME,
      appProperties: { jobId: PHONE_A, status: 'archived' },
    }
    const fromActive = syncJobsFromFolders(
      [site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'active' })],
      [archivedFolder],
      NOW,
      () => 'unused',
      true,
    )
    expect(fromActive.jobs[0]?.status).toBe('archived')
    expect(partitionJobs(fromActive.jobs, true).active).toEqual([])

    const already = syncJobsFromFolders(fromActive.jobs, [archivedFolder], NOW, () => 'unused', true)
    expect(already.jobs[0]?.status).toBe('archived')
    expect(partitionJobs(already.jobs, true).active).toEqual([])

    const fresh = syncJobsFromFolders([], [archivedFolder], NOW, () => 'generated-id', true)
    expect(fresh.jobs[0]?.id).toBe(PHONE_A)
    expect(fresh.jobs[0]?.status).toBe('archived')
    expect(activeJobs(fresh.jobs, true)).toEqual([])

    const missingFolder = syncJobsFromFolders(
      [site({ id: 'hidden-job', name: BATH_NAME, driveFolderId: 'folder-2', status: 'hidden' })],
      [archivedFolder],
      NOW,
      () => 'unused',
      true,
    )
    const hidden = missingFolder.jobs.find((job) => job.id === 'hidden-job')
    expect(hidden?.status).toBe('hidden')
    expect(partitionJobs(missingFolder.jobs, true).active.map((job) => job.id)).toEqual([])
    expect(partitionJobs(missingFolder.jobs, true).hidden.map((job) => job.id)).toEqual(['hidden-job'])
  })

  it('keeps the last status when a Drive status cannot be read', () => {
    const synced = syncJobsFromFolders(
      [
        site({ id: 'keep', name: JOB_NAME, driveFolderId: 'folder-1', status: 'hidden' }),
        site({ id: 'move', name: BATH_NAME, driveFolderId: 'folder-2', status: 'active' }),
      ],
      [
        { id: 'folder-1', name: JOB_NAME, appProperties: { jobId: 'keep', status: 'nope' } },
        { id: 'folder-2', name: BATH_NAME, appProperties: { jobId: 'move', status: 'archived' } },
      ],
      NOW,
      () => 'unused',
      true,
    )
    expect(synced.unread).toBe(1)
    expect(synced.jobs.find((job) => job.id === 'keep')?.status).toBe('hidden')
    expect(synced.jobs.find((job) => job.id === 'move')?.status).toBe('archived')
    expect(partitionJobs(synced.jobs, true).active).toEqual([])
    expect(partitionJobs(synced.jobs, true).hidden.map((job) => job.id)).toEqual(['keep'])
    expect(partitionJobs(synced.jobs, true).archived.map((job) => job.id)).toEqual(['move'])
  })
})

describe('blocks', () => {
  it('does not archive while this phone still has a queued upload', async () => {
    const { store, calls } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A, status: 'active' } } })
    const drive = new DriveClient('token')
    const result = await changeJobStatus({
      enabled: true,
      online: true,
      job: site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'active' }),
      next: 'archived',
      uploads: [{ jobsiteId: PHONE_A, status: 'queued' }],
      now: NOW,
      drive,
    })
    expect(result).toEqual({ ok: false, message: UPLOADS_BUSY_MESSAGE })
    expect(store['folder-1']?.status).toBe('active')
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('does not archive while another phone has a recent uploading marker', async () => {
    const { store, calls } = mockDrive({
      store: {
        'folder-1': {
          jobId: PHONE_A,
          status: 'active',
          uploadingAt: new Date(NOW - 60_000).toISOString(),
          uploadingDevice: 'other-phone',
        },
      },
    })
    const drive = new DriveClient('token')
    const result = await changeJobStatus({
      enabled: true,
      online: true,
      job: site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1' }),
      next: 'hidden',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(result).toEqual({ ok: false, message: UPLOADS_BUSY_MESSAGE })
    expect(store['folder-1']?.status).toBe('active')
    expect(store['folder-1']?.uploadingDevice).toBe('other-phone')
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('allows archive when the uploading marker is stale', async () => {
    const { store } = mockDrive({
      store: {
        'folder-1': {
          jobId: PHONE_A,
          status: 'active',
          uploadingAt: new Date(NOW - UPLOAD_MARKER_EXPIRY_MS - 1_000).toISOString(),
          uploadingDevice: 'other-phone',
        },
      },
    })
    const drive = new DriveClient('token')
    const result = await changeJobStatus({
      enabled: true,
      online: true,
      job: site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'active' }),
      next: 'archived',
      uploads: [{ jobsiteId: PHONE_A, status: 'failed' }],
      now: NOW,
      drive,
    })
    expect(result).toEqual({ ok: true, status: 'archived' })
    expect(store['folder-1']?.status).toBe('archived')
    expect(store['folder-1']?.jobId).toBe(PHONE_A)
    expect(store['folder-1']?.uploadingDevice).toBe('other-phone')
  })

  it('does not change status while offline', async () => {
    const drive = {
      readJobFolder: async () => {
        throw new Error('should not read')
      },
      writeJobStatus: async () => {
        throw new Error('should not write')
      },
    }
    const result = await changeJobStatus({
      enabled: true,
      online: false,
      job: site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'active' }),
      next: 'archived',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(result).toEqual({ ok: false, message: OFFLINE_STATUS_MESSAGE })
  })

  it('keeps the last status when the folder read fails', async () => {
    const { calls } = mockDrive({ store: { 'folder-1': { jobId: PHONE_A, status: 'archived' } }, reject: true })
    const drive = new DriveClient('token')
    const result = await changeJobStatus({
      enabled: true,
      online: true,
      job: site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'archived' }),
      next: 'active',
      uploads: [],
      now: NOW,
      drive,
    })
    expect(result).toEqual({ ok: false, message: STATUS_UNREAD_MESSAGE })
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false)
  })
})

describe('switch off', () => {
  it('keeps the old single list and does not write status', async () => {
    const local = [site({ id: 'local-job', name: JOB_NAME, latitude: 10, longitude: 20 })]
    const folders = [{ id: 'folder-1', name: JOB_NAME, appProperties: { jobId: PHONE_A, status: 'archived' } }]
    const off = syncJobsFromFolders(local, folders, NOW, () => 'generated', false)
    const plain = mergeDriveJobsites(local, folders, NOW, () => 'generated')
    expect(off.unread).toBe(0)
    expect(off.jobs.map((job) => job.id)).toEqual(plain.map((job) => job.id))
    expect(off.jobs[0]?.status).toBeUndefined()
    expect(off.jobs[0]?.latitude).toBe(10)
    expect(partitionJobs(off.jobs, false).active.map((job) => job.id)).toEqual(plain.map((job) => job.id))
    expect(partitionJobs(off.jobs, false).archived).toEqual([])
    expect(partitionJobs(off.jobs, false).hidden).toEqual([])
    expect(activeJobs(off.jobs, false)).toHaveLength(1)

    const stored = [site({ id: PHONE_A, name: JOB_NAME, driveFolderId: 'folder-1', status: 'hidden' })]
    expect(partitionJobs(stored, false).active.map((job) => job.id)).toEqual([PHONE_A])

    let reads = 0
    const result = await changeJobStatus({
      enabled: false,
      online: true,
      job: stored[0]!,
      next: 'archived',
      uploads: [],
      now: NOW,
      drive: {
        readJobFolder: async () => {
          reads += 1
          return { ok: false, reason: 'unknown' }
        },
        writeJobStatus: async () => {
          reads += 1
          return 'archived'
        },
      },
    })
    expect(result.ok).toBe(false)
    expect(reads).toBe(0)
  })
})
