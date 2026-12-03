/**
 * @vitest-environment happy-dom
 */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UploadMeta } from '../types'
import { pendingUploadCount } from '../lib/format'
import { TabBar } from './TabBar'
import { UploadsScreen } from './UploadsScreen'

function row(partial: Partial<UploadMeta>): UploadMeta {
  return {
    id: 'photo-1',
    kind: 'photo',
    ingestMode: 'capture',
    status: 'uploading',
    filename: 'photo.jpg',
    mimeType: 'image/jpeg',
    contentHash: 'ab'.repeat(32),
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
    tag: 'Before',
    byteSize: 1200,
    progress: 0.02,
    error: null,
    driveFileId: null,
    attempts: 0,
    retryAfter: null,
    createdAt: 1,
    batchId: 'b',
    keepBlob: false,
    ...partial,
  }
}

const api = vi.hoisted(() => ({
  tab: 'uploads' as 'camera' | 'jobs' | 'uploads',
  setTab: () => undefined,
  uploads: [] as UploadMeta[],
  auth: { status: 'signed_in' as const, email: 'person@example.com', expiresAt: 1 },
  online: true,
  retry: vi.fn(async () => undefined),
  retryAll: vi.fn(async () => undefined),
  retryFailed: vi.fn(async () => undefined),
  cancelUpload: vi.fn(async () => undefined),
  removeUpload: vi.fn(async () => undefined),
  clearFinished: vi.fn(async () => undefined),
  openDraftReview: vi.fn(async () => undefined),
  copySavedNote: vi.fn(async () => undefined),
  shareSavedNote: vi.fn(async () => undefined),
}))

vi.mock('../state/useApp', () => ({
  useApp: () => api,
}))

describe('upload screen', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    api.uploads = []
    api.online = true
    api.auth = { status: 'signed_in', email: 'person@example.com', expiresAt: 1 }
    api.retry.mockClear()
    api.retryAll.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  async function render(node: ReactNode) {
    await act(async () => {
      root.render(node)
    })
  }

  it('does not show a fake percent for a row left at 2%', async () => {
    api.uploads = [row({ status: 'uploading', progress: 0.02 })]
    await render(<UploadsScreen />)
    const label = host.querySelector('[data-testid="upload-label"]')
    expect(label?.textContent).toBe('Preparing upload')
    expect(host.textContent).not.toContain('2%')
    expect(host.textContent).not.toContain('%')
  })

  it('shows a real percent only after progress is known', async () => {
    api.uploads = [row({ status: 'uploading', progress: 0.42, progressKnown: true })]
    await render(<UploadsScreen />)
    expect(host.querySelector('[data-testid="upload-label"]')?.textContent).toBe('Sending — 42%')
  })

  it('ignores two extra Retry taps', async () => {
    api.uploads = [row({ status: 'failed', progress: 0 })]
    await render(<UploadsScreen />)
    const button = host.querySelector('[data-testid="retry-upload"]')
    if (!(button instanceof HTMLButtonElement)) throw new Error('missing retry')
    await act(async () => {
      button.click()
      button.click()
      button.click()
    })
    expect(api.retry).toHaveBeenCalledTimes(1)
  })

  it('ignores two extra Retry all taps', async () => {
    api.uploads = [row({ status: 'failed', progress: 0 })]
    await render(<UploadsScreen />)
    const button = host.querySelector('[data-testid="retry-all"]')
    if (!(button instanceof HTMLButtonElement)) throw new Error('missing retry all')
    await act(async () => {
      button.click()
      button.click()
      button.click()
    })
    expect(api.retryAll).toHaveBeenCalledTimes(1)
  })

  it('counts cancelled rows on the tab badge and skips finished rows', async () => {
    api.uploads = [
      row({ id: 'a', status: 'cancelled' }),
      row({ id: 'b', status: 'queued' }),
      row({ id: 'c', status: 'done' }),
      row({ id: 'd', status: 'duplicate' }),
    ]
    expect(pendingUploadCount(api.uploads)).toBe(2)
    api.tab = 'camera'
    await render(<TabBar />)
    const badge = host.querySelector('nav span.rounded-full')
    expect(badge?.textContent).toBe('2')
  })
})
