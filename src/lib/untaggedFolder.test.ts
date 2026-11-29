import { afterEach, describe, expect, it, vi } from 'vitest'
import { brand } from '../config/brand'
import type { UploadMeta } from '../types'
import { DriveClient, destinationFolder } from './drive'
import { DriveAuthError } from './queuePolicy'
import { defaultTagReplacesUncategorized, planUntaggedFolderRename } from './normalize'

const FOLDER = 'application/vnd.google-apps.folder'
const JOB = 'job'

type Node = { id: string; name: string; parentId: string; mimeType: string }
type Call = { method: string; url: string; body: Record<string, unknown> | null }

function photo(tag: string | null, kind: 'photo' | 'note' = 'photo'): UploadMeta {
  return {
    id: '1',
    kind,
    ingestMode: kind === 'note' ? 'note' : 'dump',
    status: 'queued',
    filename: kind === 'note' ? 'note.txt' : '20240615-083045_abcdef12.jpg',
    mimeType: kind === 'note' ? 'text/plain' : 'image/jpeg',
    contentHash: 'a'.repeat(64),
    capturedAtLocal: '2024:06:15 08:30:45',
    capturedAtIso: null,
    latitude: null,
    longitude: null,
    gpsSource: 'none',
    suggestionSource: 'selected',
    distanceMeters: null,
    hint: '',
    jobsiteId: 'site-1',
    jobsiteName: 'Example job',
    tag: tag as UploadMeta['tag'],
    byteSize: 10,
    progress: 0,
    error: null,
    driveFileId: null,
    attempts: 0,
    retryAfter: null,
    createdAt: 1,
    batchId: 'b',
    keepBlob: true,
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function install(nodes: Node[], rename: 'ok' | 'fail' | 'auth' = 'ok') {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const href = String(url)
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
      calls.push({ method, url: href, body })
      if (method === 'GET' && href.includes('/files?')) {
        const query = new URL(href).searchParams.get('q') ?? ''
        const parent = /'([^']+)' in parents/.exec(query)?.[1] ?? ''
        let rows = nodes.filter((node) => node.parentId === parent)
        if (query.includes(`mimeType='${FOLDER}'`)) rows = rows.filter((node) => node.mimeType === FOLDER)
        return json({
          files: rows.map((node) => ({ id: node.id, name: node.name, mimeType: node.mimeType })),
        })
      }
      if (method === 'PATCH' && body && typeof body.name === 'string') {
        if (rename === 'fail') return new Response('nope', { status: 500 })
        if (rename === 'auth') return new Response('nope', { status: 401 })
        const id = decodeURIComponent(/\/files\/([^/?]+)/.exec(href)?.[1] ?? '')
        const node = nodes.find((item) => item.id === id)
        if (!node || node.mimeType !== FOLDER) return json({}, 404)
        node.name = body.name
        return json({ id: node.id, name: node.name })
      }
      if (method === 'POST' && body?.mimeType === FOLDER) {
        const id = `created-${nodes.length + 1}`
        const parents = body.parents as string[]
        nodes.push({ id, name: String(body.name), parentId: parents[0] ?? '', mimeType: FOLDER })
        return json({ id, name: body.name })
      }
      return json({}, 404)
    }),
  )
  return calls
}

function patches(calls: Call[]) {
  return calls.filter((call) => call.method === 'PATCH')
}

function creates(calls: Call[]) {
  return calls.filter((call) => call.method === 'POST')
}

function expectNeverTrashed(calls: Call[], trash: ReturnType<typeof vi.spyOn>) {
  expect(calls.some((call) => call.body != null && 'trashed' in call.body)).toBe(false)
  expect(trash).not.toHaveBeenCalled()
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  ;(brand as { defaultTag: string }).defaultTag = 'Photos'
})

describe('untagged folder plan', () => {
  it('renames only when the new default folder is missing', () => {
    expect(defaultTagReplacesUncategorized('Photos')).toBe(true)
    expect(defaultTagReplacesUncategorized('Uncategorized')).toBe(false)
    expect(defaultTagReplacesUncategorized(' uncategorized ')).toBe(false)
    expect(
      planUntaggedFolderRename([{ id: 'old', name: '  UNCATEGORIZED  ' }], 'Photos'),
    ).toEqual({ action: 'rename', folderId: 'old' })
    expect(
      planUntaggedFolderRename(
        [
          { id: 'old', name: 'Uncategorized' },
          { id: 'new', name: 'photos' },
        ],
        'Photos',
      ),
    ).toEqual({ action: 'leave' })
    expect(planUntaggedFolderRename([{ id: 'new', name: ' Photos ' }], 'Photos')).toEqual({ action: 'leave' })
    expect(planUntaggedFolderRename([], 'Photos')).toEqual({ action: 'leave' })
    expect(planUntaggedFolderRename([{ id: 'old', name: 'Uncategorized' }], 'Uncategorized')).toEqual({ action: 'skip' })
    expect(planUntaggedFolderRename([{ id: 'other', name: 'Uncategorized photos' }], 'Photos')).toEqual({ action: 'leave' })
  })
})

describe('untagged folder migration', () => {
  it('renames a direct Uncategorized folder once, and a legacy tag does not create it again', async () => {
    const nodes: Node[] = [
      { id: 'old', name: '  UNCATEGORIZED  ', parentId: JOB, mimeType: FOLDER },
      { id: 'pic', name: 'a.jpg', parentId: 'old', mimeType: 'image/jpeg' },
    ]
    const calls = install(nodes)
    const drive = new DriveClient('token')
    const trash = vi.spyOn(drive, 'trashFile')

    const listed = await drive.listJobFiles(JOB)
    expect(listed).toEqual([
      expect.objectContaining({ id: 'pic', folderName: 'Photos' }),
    ])
    expect(patches(calls)).toEqual([
      expect.objectContaining({ body: { name: 'Photos' } }),
    ])
    expect(creates(calls)).toHaveLength(0)
    expect(nodes.find((node) => node.id === 'old')?.name).toBe('Photos')

    const again = await destinationFolder(drive, photo('Uncategorized'), JOB)
    expect(again).toBe('old')
    expect(patches(calls)).toHaveLength(1)
    expect(creates(calls)).toHaveLength(0)
    expect(calls.some((call) => call.body?.name === 'Uncategorized')).toBe(false)
    expectNeverTrashed(calls, trash)
  })

  it('leaves both folders in place and does not trash either one', async () => {
    const nodes: Node[] = [
      { id: 'old', name: 'Uncategorized', parentId: JOB, mimeType: FOLDER },
      { id: 'new', name: 'photos', parentId: JOB, mimeType: FOLDER },
      { id: 'old-pic', name: 'old.jpg', parentId: 'old', mimeType: 'image/jpeg' },
      { id: 'new-pic', name: 'new.jpg', parentId: 'new', mimeType: 'image/jpeg' },
    ]
    const calls = install(nodes)
    const drive = new DriveClient('token')
    const trash = vi.spyOn(drive, 'trashFile')

    const listed = await drive.listJobFiles(JOB)
    expect(listed.map((file) => ({ id: file.id, folderName: file.folderName }))).toEqual([
      { id: 'new-pic', folderName: 'photos' },
      { id: 'old-pic', folderName: 'Uncategorized' },
    ])
    const parent = await destinationFolder(drive, photo(null), JOB)
    expect(parent).toBe('new')
    expect(patches(calls)).toHaveLength(0)
    expect(creates(calls)).toHaveLength(0)
    expect(nodes.map((node) => node.name).sort()).toEqual(['Uncategorized', 'new.jpg', 'old.jpg', 'photos'])
    expectNeverTrashed(calls, trash)
  })

  it('keeps writing to Uncategorized and does not create Photos when the rename fails', async () => {
    const nodes: Node[] = [
      { id: 'old', name: 'Uncategorized', parentId: JOB, mimeType: FOLDER },
      { id: 'pic', name: 'a.jpg', parentId: 'old', mimeType: 'image/jpeg' },
    ]
    const calls = install(nodes, 'fail')
    const drive = new DriveClient('token')
    const trash = vi.spyOn(drive, 'trashFile')

    const listed = await drive.listJobFiles(JOB)
    expect(listed[0]).toEqual(expect.objectContaining({ id: 'pic', folderName: 'Uncategorized' }))
    const first = await destinationFolder(drive, photo('Uncategorized'), JOB)
    const second = await destinationFolder(drive, photo(null), JOB)
    expect(first).toBe('old')
    expect(second).toBe('old')
    expect(creates(calls)).toHaveLength(0)
    expect(nodes.find((node) => node.id === 'old')?.name).toBe('Uncategorized')
    expect(nodes.some((node) => node.name === 'Photos')).toBe(false)
    expectNeverTrashed(calls, trash)
  })

  it('does not rename an Uncategorized folder that is not a direct child', async () => {
    const nodes: Node[] = [
      { id: 'before', name: 'Before', parentId: JOB, mimeType: FOLDER },
      { id: 'nested', name: 'Uncategorized', parentId: 'before', mimeType: FOLDER },
      { id: 'pic', name: 'a.jpg', parentId: 'before', mimeType: 'image/jpeg' },
    ]
    const calls = install(nodes)
    const drive = new DriveClient('token')
    const trash = vi.spyOn(drive, 'trashFile')

    const listed = await drive.listJobFiles(JOB)
    expect(listed).toEqual([expect.objectContaining({ id: 'pic', folderName: 'Before' })])
    const parent = await destinationFolder(drive, photo(null), JOB)
    expect(patches(calls)).toHaveLength(0)
    expect(nodes.find((node) => node.id === 'nested')?.name).toBe('Uncategorized')
    expect(creates(calls)).toEqual([
      expect.objectContaining({ body: expect.objectContaining({ name: 'Photos', parents: [JOB] }) }),
    ])
    expect(parent).toBe(nodes.find((node) => node.name === 'Photos')?.id)
    expectNeverTrashed(calls, trash)
  })

  it('does not rename a file that is named Uncategorized', async () => {
    const nodes: Node[] = [{ id: 'file', name: 'Uncategorized', parentId: JOB, mimeType: 'image/jpeg' }]
    const calls = install(nodes)
    const drive = new DriveClient('token')
    const trash = vi.spyOn(drive, 'trashFile')

    const parent = await destinationFolder(drive, photo(null), JOB)
    expect(patches(calls)).toHaveLength(0)
    expect(nodes.find((node) => node.id === 'file')?.name).toBe('Uncategorized')
    expect(creates(calls).map((call) => call.body?.name)).toEqual(['Photos'])
    expect(parent).not.toBe('file')
    expectNeverTrashed(calls, trash)
  })

  it('creates Photos for a new job and does not rename when the default is still Uncategorized', async () => {
    const empty = install([])
    const drive = new DriveClient('token')
    const created = await destinationFolder(drive, photo(null), JOB)
    expect(patches(empty)).toHaveLength(0)
    expect(creates(empty).map((call) => call.body?.name)).toEqual(['Photos'])
    expect(created).toBe('created-1')

    ;(brand as { defaultTag: string }).defaultTag = 'Uncategorized'
    const nodes: Node[] = [{ id: 'old', name: 'Uncategorized', parentId: JOB, mimeType: FOLDER }]
    const calls = install(nodes)
    const legacy = new DriveClient('token')
    const trash = vi.spyOn(legacy, 'trashFile')
    const parent = await destinationFolder(legacy, photo(null), JOB)
    expect(parent).toBe('old')
    expect(patches(calls)).toHaveLength(0)
    expect(creates(calls)).toHaveLength(0)
    expectNeverTrashed(calls, trash)
  })

  it('renames the untagged folder when the upload itself is tagged Before', async () => {
    const nodes: Node[] = [{ id: 'old', name: 'Uncategorized', parentId: JOB, mimeType: FOLDER }]
    const calls = install(nodes)
    const drive = new DriveClient('token')
    const trash = vi.spyOn(drive, 'trashFile')

    const parent = await destinationFolder(drive, photo('Before'), JOB)
    expect(nodes.find((node) => node.id === 'old')?.name).toBe('Photos')
    expect(parent).not.toBe('old')
    expect(creates(calls).map((call) => call.body?.name)).toEqual(['Before'])
    expect(creates(calls)[0]?.body?.parents).toEqual([JOB])
    expectNeverTrashed(calls, trash)
  })

  it('does not create Photos when the rename is refused because sign-in expired', async () => {
    const nodes: Node[] = [{ id: 'old', name: 'Uncategorized', parentId: JOB, mimeType: FOLDER }]
    const calls = install(nodes, 'auth')
    const drive = new DriveClient('token')
    await expect(destinationFolder(drive, photo(null), JOB)).rejects.toBeInstanceOf(DriveAuthError)
    expect(creates(calls)).toHaveLength(0)
    expect(nodes[0]?.name).toBe('Uncategorized')
  })
})
