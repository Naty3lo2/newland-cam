import { afterEach, describe, expect, it, vi } from 'vitest'
import { DriveClient } from './drive'
import { DRIVE_CREATED_BY, driveFileMetadata, hasLegacyNewlandProof, isNewlandCreatedFile } from './driveMeta'
import type { UploadMeta } from '../types'

function meta(): UploadMeta {
  return {
    id: '1',
    kind: 'note',
    ingestMode: 'note',
    status: 'queued',
    filename: '20261127-174012_site-walk.txt',
    mimeType: 'text/plain',
    contentHash: 'a'.repeat(64),
    capturedAtLocal: '2026:11:27 17:40:12',
    capturedAtIso: '2026-11-27T17:40:12.000Z',
    latitude: null,
    longitude: null,
    gpsSource: 'none',
    suggestionSource: 'selected',
    distanceMeters: null,
    hint: 'Jobsite note',
    jobsiteId: 'site-1',
    jobsiteName: '2026-11 Bodkin - 616 Sunset Dr - ADU',
    tag: 'Uncategorized',
    byteSize: 20,
    progress: 0,
    error: null,
    driveFileId: null,
    attempts: 0,
    retryAfter: null,
    createdAt: 1,
    batchId: 'batch',
    keepBlob: true,
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('upload stamp', () => {
  it('sets private createdBy and appVersion on every upload', () => {
    const note = driveFileMetadata(meta(), ['notes-folder'], 'jobsite-folder')
    const photo = driveFileMetadata({ ...meta(), kind: 'photo', mimeType: 'image/jpeg' }, ['before'], 'jobsite-folder')
    const audio = driveFileMetadata(
      { ...meta(), kind: 'note', mimeType: 'audio/mp4', filename: '20261127-163316_note-2.m4a' },
      ['notes-folder'],
      'jobsite-folder',
    )
    for (const metadata of [note, photo, audio]) {
      const props = metadata.appProperties as Record<string, string>
      expect(props.createdBy).toBe(DRIVE_CREATED_BY)
      expect(props.appVersion).toBe('1.0.0')
      expect(props.source).toBe(DRIVE_CREATED_BY)
    }
    expect(note).not.toHaveProperty('properties')
  })

  it('does not treat a filename or an old source-only file as deletable', () => {
    expect(isNewlandCreatedFile({ mimeType: 'audio/mp4', appProperties: { createdBy: 'newland-cam' } })).toBe(true)
    expect(
      isNewlandCreatedFile({
        mimeType: 'audio/mp4',
        appProperties: { source: 'newland-cam', contentHash: 'ab'.repeat(32), jobsiteFolderId: 'job' },
      }),
    ).toBe(false)
    expect(isNewlandCreatedFile({ mimeType: 'application/vnd.google-apps.folder', appProperties: { createdBy: 'newland-cam' } })).toBe(
      false,
    )
    expect(
      hasLegacyNewlandProof({
        mimeType: 'audio/mp4',
        appProperties: { source: 'newland-cam', contentHash: 'ab'.repeat(32), jobsiteFolderId: 'job' },
      }),
    ).toBe(true)
    expect(hasLegacyNewlandProof({ mimeType: 'audio/mp4', appProperties: { source: 'newland-cam' } })).toBe(false)
    expect(hasLegacyNewlandProof({ mimeType: 'audio/mp4', name: '20261127-163316_note-2.m4a' } as { mimeType: string })).toBe(
      false,
    )
  })
})

const LEGACY_HASH = 'ab'.repeat(32)

function legacyFile(id: string, appProperties?: Record<string, string>) {
  return {
    id,
    name: '20261127-163316_note-2.m4a',
    mimeType: 'audio/mp4',
    appProperties,
  }
}

describe('legacy restamp', () => {
  it('writes createdBy onto a file this app already marked, then trashFile accepts it', async () => {
    const methods: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        const href = String(url)
        methods.push(`${method} ${href.includes('fields=id,appProperties') ? 'stamp' : href.includes('fields=id,trashed') ? 'trash' : href.includes('/files?') ? 'list' : 'read'}`)
        if (method === 'GET' && href.includes('/files?')) {
          return json({
            files: [
              legacyFile('legacy-m4a', {
                source: 'newland-cam',
                contentHash: LEGACY_HASH,
                jobsiteFolderId: 'job-1',
              }),
            ],
          })
        }
        if (method === 'PATCH' && href.includes('fields=id,appProperties')) {
          expect(JSON.parse(String(init?.body))).toEqual({
            appProperties: { createdBy: 'newland-cam', appVersion: '1.0.0' },
          })
          return json({ id: 'legacy-m4a' })
        }
        if (method === 'GET' && href.includes('/files/legacy-m4a')) {
          return json({
            id: 'legacy-m4a',
            mimeType: 'audio/mp4',
            parents: ['notes'],
            appProperties: { createdBy: 'newland-cam', appVersion: '1.0.0', source: 'newland-cam' },
          })
        }
        if (method === 'PATCH' && href.includes('fields=id,trashed')) {
          return json({ id: 'legacy-m4a', trashed: true })
        }
        return json({}, 404)
      }),
    )
    const drive = new DriveClient('token')
    const listed = await drive.listJobFiles('job-1')
    expect(listed.map((file) => ({ id: file.id, createdByApp: file.createdByApp }))).toEqual([
      { id: 'legacy-m4a', createdByApp: true },
    ])
    await drive.trashFile('legacy-m4a')
    expect(methods).toEqual(['GET list', 'PATCH stamp', 'GET read', 'PATCH trash'])
  })

  it('does not restamp a file missing the hash or folder id, and trashFile still refuses it', async () => {
    const methods: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        const href = String(url)
        methods.push(method)
        if (method === 'GET' && href.includes('/files?')) {
          return json({ files: [legacyFile('partial', { source: 'newland-cam' })] })
        }
        if (method === 'GET' && href.includes('/files/partial')) {
          return json({
            id: 'partial',
            mimeType: 'audio/mp4',
            parents: ['notes'],
            appProperties: { source: 'newland-cam' },
          })
        }
        return json({}, 500)
      }),
    )
    const drive = new DriveClient('token')
    const listed = await drive.listJobFiles('job-1')
    expect(listed[0]?.createdByApp).toBe(false)
    await expect(drive.trashFile('partial')).rejects.toThrow(/not created by Newland Cam/)
    expect(methods).toEqual(['GET', 'GET'])
  })

  it('does not restamp from a filename alone', async () => {
    const methods: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        methods.push(init?.method ?? 'GET')
        return json({
          files: [{ id: 'by-name', name: '20261127-163316_note-2.m4a', mimeType: 'audio/mp4' }],
        })
      }),
    )
    const listed = await new DriveClient('token').listJobFiles('job-1')
    expect(listed[0]?.createdByApp).toBe(false)
    expect(methods).toEqual(['GET'])
  })

  it('does not restamp when the file list cannot be read', async () => {
    const methods: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        methods.push(init?.method ?? 'GET')
        return new Response('unavailable', { status: 500 })
      }),
    )
    await expect(new DriveClient('token').listJobFiles('job-1')).rejects.toThrow()
    expect(methods).toEqual(['GET'])
  })
})

describe('trashFile', () => {
  it('refuses a file without the createdBy stamp and does not patch it', async () => {
    const fetchMock = vi.fn(async () =>
      json({
        id: 'company-doc',
        mimeType: 'application/pdf',
        parents: ['jobsite'],
        appProperties: {},
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    await expect(new DriveClient('token').trashFile('company-doc')).rejects.toThrow(/not created by Newland Cam/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('refuses a folder even if it carries the stamp', async () => {
    const fetchMock = vi.fn(async () =>
      json({
        id: 'folder',
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['jobs'],
        appProperties: { createdBy: 'newland-cam' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    await expect(new DriveClient('token').trashFile('folder')).rejects.toThrow(/Folders are not deleted/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('refuses when the metadata fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 500 })))
    await expect(new DriveClient('token').trashFile('missing')).rejects.toThrow(/not trashed/)
  })

  it('trashes a file only after the stamp is read back', async () => {
    const methods: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        methods.push(method)
        if (method === 'GET') {
          return json({
            id: 'note',
            mimeType: 'text/plain',
            parents: ['notes'],
            appProperties: { createdBy: 'newland-cam', appVersion: '1.0.0' },
          })
        }
        expect(JSON.parse(String(init?.body))).toEqual({ trashed: true })
        return json({ id: 'note', trashed: true })
      }),
    )
    await new DriveClient('token').trashFile('note')
    expect(methods).toEqual(['GET', 'PATCH'])
  })
})
