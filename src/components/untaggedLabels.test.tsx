/**
 * @vitest-environment happy-dom
 */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DriveListedFile } from '../lib/drive'
import type { Jobsite, UploadMeta } from '../types'
import { CaptureSession } from './CaptureSession'
import { DumpReview } from './DumpReview'
import { JobFolderSheet } from './JobFolderSheet'
import { UploadsScreen } from './UploadsScreen'

function job(): Jobsite {
  return {
    id: 'job-1',
    name: 'Example job',
    address: '',
    latitude: null,
    longitude: null,
    driveFolderId: 'folder-1',
    driveFolderName: 'Example job',
    createdAt: 1,
    lastUsedAt: 1,
  }
}

function queued(tag: string | null): UploadMeta {
  return {
    id: 'upload-1',
    kind: 'photo',
    ingestMode: 'dump',
    status: 'queued',
    filename: '20240615-083045_abcdef12.jpg',
    mimeType: 'image/jpeg',
    contentHash: 'a'.repeat(64),
    capturedAtLocal: '2024:06:15 08:30:45',
    capturedAtIso: null,
    latitude: null,
    longitude: null,
    gpsSource: 'none',
    suggestionSource: 'selected',
    distanceMeters: null,
    hint: '',
    jobsiteId: 'job-1',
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
    keepBlob: false,
  }
}

const files: DriveListedFile[] = [
  { id: 'pic', name: 'a.jpg', mimeType: 'image/jpeg', folderName: 'Photos', createdByApp: true },
  { id: 'before', name: 'b.jpg', mimeType: 'image/jpeg', folderName: 'Before', createdByApp: true },
]

const api = vi.hoisted(() => ({
  uploads: [] as UploadMeta[],
  reviewIds: [] as string[],
  previewUrls: {} as Record<string, string>,
  auth: { status: 'signed_in' as const, email: 'person@example.com', expiresAt: 0 },
  updatePhotos: async () => undefined,
  sendDrafts: async () => undefined,
  discardDrafts: async () => undefined,
  beginAssign: () => undefined,
  closeOverlay: () => undefined,
  online: true,
  retry: async () => undefined,
  retryFailed: async () => undefined,
  clearFinished: async () => undefined,
  openDraftReview: async () => undefined,
  copySavedNote: async () => undefined,
  shareSavedNote: async () => undefined,
  activeJobsite: null as Jobsite | null,
  tag: null as string | null,
  takePhotos: () => undefined,
  jobsites: [] as Jobsite[],
  jobFolderId: null as string | null,
  savedNotes: [] as [],
  copyNoteText: async () => undefined,
  shareNoteText: async () => undefined,
  listJobDriveFiles: async (_id: string) => ({ ok: true as const, files }),
  trashJobDriveFiles: async () => ({ trashed: 0, failed: [] as string[] }),
}))

vi.mock('../state/useApp', () => ({
  useApp: () => api,
}))

describe('untagged folder labels', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    api.uploads = []
    api.reviewIds = []
    api.activeJobsite = null
    api.tag = null
    api.jobsites = []
    api.jobFolderId = null
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    host.remove()
  })

  async function render(node: ReactNode) {
    await act(async () => {
      root.render(node)
    })
  }

  it('shows Photos for a legacy Uncategorized upload, a skipped tag, and the job folder', async () => {
    api.uploads = [queued('Uncategorized')]
    api.reviewIds = ['upload-1']
    await render(<DumpReview />)
    expect(host.textContent).toContain('Untagged photos save to Photos.')
    expect(host.textContent).not.toContain('Uncategorized')

    await render(<UploadsScreen />)
    expect(host.textContent).toContain('Photos')
    expect(host.textContent).not.toContain('Uncategorized')

    api.uploads = [queued('Before')]
    await render(<UploadsScreen />)
    expect(host.textContent).toContain('Before')

    api.activeJobsite = job()
    api.tag = null
    await render(<CaptureSession />)
    expect(host.textContent).toContain('Example job · Photos')

    api.tag = 'Uncategorized'
    await render(<CaptureSession />)
    expect(host.textContent).toContain('Example job · Photos')
    expect(host.textContent).not.toContain('Uncategorized')

    api.jobsites = [job()]
    api.jobFolderId = 'job-1'
    await render(<JobFolderSheet />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(host.textContent).toContain('Photos')
    expect(host.textContent).toContain('Before')
    expect(host.textContent).not.toContain('Uncategorized')
  })
})
