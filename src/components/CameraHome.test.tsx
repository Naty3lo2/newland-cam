/**
 * @vitest-environment happy-dom
 */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { brand } from '../config/brand'
import { connectionBanner, type AuthStatus } from '../lib/connection'
import { CameraHome } from './CameraHome'
import { MainStage } from './MainStage'

const problemStates: AuthStatus[] = [
  'signing_in',
  'unconfigured',
  'needs_allowlist',
  'signed_out',
  'expired',
  'denied',
  'missing_scope',
]

const api = vi.hoisted(() => ({
  tab: 'camera' as 'camera' | 'jobs' | 'uploads',
  connection: null as ReturnType<typeof connectionBanner>,
  activeJobsite: null as {
    id: string
    name: string
    address: string
    latitude: number | null
    longitude: number | null
    driveFolderId: string | null
    driveFolderName: string | null
    createdAt: number
    lastUsedAt: number
  } | null,
  selectionSource: null as 'manual' | 'gps' | null,
  nearby: null as { id: string; name: string; distanceMeters: number } | null,
  useNearby: () => undefined,
  tag: null as string | null,
  toggleTag: (_tag: string) => undefined,
  geo: { status: 'idle' as 'idle' | 'locating' | 'denied' | 'unavailable' | 'ready', latitude: 0, longitude: 0, accuracy: null as number | null },
  takePhotos: () => undefined,
  dumpPhotos: () => undefined,
  openJobsites: (_intent: string | null) => undefined,
  openVoice: () => undefined,
  installHint: false,
  dismissInstall: () => undefined,
  jobsites: [] as [],
  selectJobsite: () => undefined,
  openEditJobsite: () => undefined,
  openAddJobsite: () => undefined,
  setTab: () => undefined,
  auth: { status: 'signed_in' as string, email: 'person@example.com', expiresAt: 0 },
  signIn: (_prompt: string) => undefined,
  signOut: () => undefined,
  syncDrive: () => undefined,
  syncing: false,
  driveWarning: null,
  driveInfo: null,
  openJobsiteDrive: () => undefined,
  openJobFolder: () => undefined,
  setJobStatus: () => undefined,
  uploads: [] as [],
  online: true,
  retry: () => undefined,
  retryFailed: () => undefined,
  clearFinished: () => undefined,
  openDraftReview: () => undefined,
  copySavedNote: () => undefined,
  shareSavedNote: () => undefined,
}))

vi.mock('../state/useApp', () => ({
  useApp: () => api,
}))

describe('CameraHome', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    api.tab = 'camera'
    api.connection = null
    api.activeJobsite = null
    api.selectionSource = null
    api.nearby = null
    api.useNearby = () => undefined
    api.tag = null
    api.toggleTag = () => undefined
    api.geo = { status: 'idle', latitude: 0, longitude: 0, accuracy: null }
    api.takePhotos = () => undefined
    api.dumpPhotos = () => undefined
    api.openJobsites = () => undefined
    api.openVoice = () => undefined
    api.installHint = false
    api.dismissInstall = () => undefined
    api.auth = { status: 'signed_in', email: 'person@example.com', expiresAt: 0 }
    api.signIn = () => undefined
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

  function button(testId: string): HTMLButtonElement {
    const found = host.querySelector(`[data-testid="${testId}"]`)
    if (!(found instanceof HTMLButtonElement)) throw new Error(`missing ${testId}`)
    return found
  }

  function tap(target: HTMLElement) {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  }

  function textAt(fragment: string): number {
    const at = (host.textContent ?? '').indexOf(fragment)
    expect(at, fragment).toBeGreaterThanOrEqual(0)
    return at
  }

  it('lays the camera screen out in the approved order', async () => {
    await render(<CameraHome />)

    const markers = [
      'Current jobsite',
      'Choose a project',
      'Select or add a jobsite',
      'Photo category · Optional',
      'Before',
      'Progress',
      'After',
      `No category — saves to ${brand.defaultTag}`,
      'Take Photos',
      'Upload Photos',
      'Select multiple from camera roll',
      'Add voice note',
      'Connected to Google Drive',
    ]
    let last = -1
    for (const marker of markers) {
      const at = textAt(marker)
      expect(at, marker).toBeGreaterThan(last)
      last = at
    }

    expect(host.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Photo category')
    expect(host.textContent).not.toContain('Dump Photos')
    expect(button('dump-photos').textContent).toContain('Upload Photos')
    expect(button('voice-note').textContent).toBe('Add voice note')
    expect(button('voice-note').textContent).not.toContain('Optional')

    const connected = host.querySelector('[data-testid="drive-connected"]')
    expect(connected?.getAttribute('role')).toBe('status')
    expect(connected?.textContent).toBe('Connected to Google Drive')
    expect(host.querySelector('[data-testid="connection-banner"]')).toBeNull()
  })

  it('keeps the jobsite actions and the real jobsite states', async () => {
    const openJobsites = vi.fn()
    const useNearby = vi.fn()
    api.openJobsites = openJobsites
    api.useNearby = useNearby
    api.nearby = { id: 'near', name: 'Oak Street', distanceMeters: 40 }
    await render(<CameraHome />)

    const card = host.querySelector('[data-testid="jobsite-card"]')
    const open = card?.querySelector('button')
    expect(open?.className).toContain('min-h-11')
    expect(button('nearby-jobsite').className).toContain('min-h-11')
    expect(button('nearby-jobsite').textContent).toContain('Use this')
    expect(card?.querySelector('svg')).not.toBeNull()

    await act(async () => {
      if (open) tap(open)
      tap(button('nearby-jobsite'))
    })
    expect(openJobsites).toHaveBeenCalledWith(null)
    expect(useNearby).toHaveBeenCalledOnce()

    api.nearby = null
    api.geo = { status: 'locating', latitude: 0, longitude: 0, accuracy: null }
    await render(<CameraHome />)
    expect(host.textContent).toContain('Finding this jobsite…')
    expect(host.textContent).toContain('Tap to add or select')

    api.geo = { status: 'denied', latitude: 0, longitude: 0, accuracy: null }
    await render(<CameraHome />)
    expect(host.textContent).toContain('Choose a project')
    expect(host.textContent).toContain('Location is off. Tap to choose a project.')

    api.activeJobsite = {
      id: 'job-1',
      name: 'Kitchen Remodel',
      address: '100 Main St',
      latitude: 1,
      longitude: 2,
      driveFolderId: null,
      driveFolderName: null,
      createdAt: 1,
      lastUsedAt: 1,
    }
    api.selectionSource = 'gps'
    api.geo = { status: 'idle', latitude: 0, longitude: 0, accuracy: null }
    await render(<CameraHome />)
    expect(host.textContent).toContain('Suggested jobsite')
    expect(host.textContent).toContain('Kitchen Remodel')
    expect(host.textContent).toContain('Tap to change project')
    expect(host.textContent).not.toContain('Current jobsite')
  })

  it('toggles photo categories and shows an icon only for the mapped tags', async () => {
    const toggleTag = vi.fn()
    api.toggleTag = toggleTag
    await render(<CameraHome />)

    for (const tag of brand.pickerTags) {
      const control = button(`tag-${tag.toLowerCase()}`)
      expect(control.getAttribute('aria-pressed')).toBe('false')
      const icon = control.querySelector('svg')
      if (tag === 'Before' || tag === 'Progress' || tag === 'After') {
        expect(icon?.getAttribute('aria-hidden')).toBe('true')
      } else {
        expect(icon).toBeNull()
      }
    }

    await act(async () => {
      tap(button('tag-before'))
      tap(button('tag-progress'))
    })
    expect(toggleTag).toHaveBeenNthCalledWith(1, 'Before')
    expect(toggleTag).toHaveBeenNthCalledWith(2, 'Progress')

    api.tag = 'Before'
    await render(<CameraHome />)
    expect(button('tag-before').getAttribute('aria-pressed')).toBe('true')
    expect(button('tag-progress').getAttribute('aria-pressed')).toBe('false')
    expect(button('tag-after').getAttribute('aria-pressed')).toBe('false')
    expect(host.textContent).toContain('Saves to Before')
    expect(host.textContent).not.toContain('No category')

    await act(async () => {
      tap(button('tag-before'))
    })
    expect(toggleTag).toHaveBeenLastCalledWith('Before')
  })

  it('keeps Take Photos, Upload Photos, and the voice note on their handlers', async () => {
    const takePhotos = vi.fn()
    const dumpPhotos = vi.fn()
    const openVoice = vi.fn()
    api.takePhotos = takePhotos
    api.dumpPhotos = dumpPhotos
    api.openVoice = openVoice
    await render(<CameraHome />)

    expect(button('take-photos').className).not.toContain('min-h-[112px]')
    expect(button('dump-photos').className).toContain('min-h-14')
    expect(button('voice-note').className).toContain('min-h-16')

    await act(async () => {
      tap(button('take-photos'))
      tap(button('dump-photos'))
      tap(button('voice-note'))
    })
    expect(takePhotos).toHaveBeenCalledOnce()
    expect(dumpPhotos).toHaveBeenCalledOnce()
    expect(openVoice).toHaveBeenCalledOnce()
  })

  it('shows the full connection card for every problem state', async () => {
    const signIn = vi.fn()
    api.signIn = signIn

    for (const status of problemStates) {
      const banner = connectionBanner(status)
      expect(banner, status).not.toBeNull()
      api.connection = banner
      api.auth = status === 'denied'
        ? { status, email: 'person@example.com', expiresAt: 0 }
        : { status, email: '', expiresAt: 0 }
      await render(<CameraHome />)

      const card = host.querySelector('[data-testid="connection-banner"]')
      expect(card, status).not.toBeNull()
      expect(card?.textContent, status).toContain(banner!.title)
      expect(card?.textContent, status).toContain(banner!.body)
      expect(host.querySelector('[data-testid="drive-connected"]'), status).toBeNull()

      const action = host.querySelector('[data-testid="connect-drive"]')
      if (banner!.action === 'connect') {
        expect(action?.textContent, status).toBe('Connect Google Drive')
      } else if (banner!.action === 'reconnect') {
        expect(action?.textContent, status).toBe('Reconnect Google Drive')
      } else {
        expect(action, status).toBeNull()
      }

      const jobsite = host.querySelector('[data-testid="jobsite-card"]')
      expect(jobsite!.compareDocumentPosition(card!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }

    api.connection = connectionBanner('signed_out')
    api.auth = { status: 'signed_out', email: '', expiresAt: 0 }
    await render(<CameraHome />)
    await act(async () => {
      tap(button('connect-drive'))
    })
    expect(signIn).toHaveBeenCalledWith('select_account')

    api.connection = connectionBanner('missing_scope')
    api.auth = { status: 'missing_scope', email: '', expiresAt: 0 }
    await render(<CameraHome />)
    await act(async () => {
      tap(button('connect-drive'))
    })
    expect(signIn).toHaveBeenLastCalledWith('consent')
  })

  it('keeps the connection card at the top of Jobs and Uploads', async () => {
    api.connection = connectionBanner('signed_out')
    api.auth = { status: 'signed_out', email: '', expiresAt: 0 }

    api.tab = 'jobs'
    await render(<MainStage />)
    const jobsBanner = host.querySelector('[data-testid="connection-banner"]')
    const jobsTitle = host.querySelector('h1')
    expect(jobsTitle?.textContent).toBe('Jobs')
    expect(jobsBanner?.textContent).toContain('Connect Google Drive to send photos')
    expect(jobsBanner!.compareDocumentPosition(jobsTitle!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(host.querySelector('[data-testid="drive-connected"]')).toBeNull()
    expect(host.textContent).not.toContain('Connected to Google Drive')

    api.tab = 'uploads'
    await render(<MainStage />)
    const uploadsBanner = host.querySelector('[data-testid="connection-banner"]')
    const uploadsTitle = host.querySelector('h1')
    expect(uploadsTitle?.textContent).toBe('Uploads')
    expect(uploadsBanner!.compareDocumentPosition(uploadsTitle!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(host.textContent).not.toContain('Connected to Google Drive')

    api.tab = 'camera'
    api.connection = null
    await render(<MainStage />)
    expect(host.querySelector('[data-testid="brand-header"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="drive-connected"]')?.textContent).toBe('Connected to Google Drive')
    expect(host.querySelector('[data-testid="connection-banner"]')).toBeNull()
  })

  it('keeps the Home Screen hint after the Drive line', async () => {
    const dismissInstall = vi.fn()
    api.installHint = true
    api.dismissInstall = dismissInstall
    await render(<CameraHome />)

    const connected = host.querySelector('[data-testid="drive-connected"]')
    const hint = [...host.querySelectorAll('p')].find((item) => item.textContent?.includes('Home Screen'))
    expect(hint?.textContent).toContain(brand.appName)
    expect(connected!.compareDocumentPosition(hint!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const dismiss = [...host.querySelectorAll('button')].find((item) => item.textContent === 'Dismiss')
    await act(async () => {
      if (dismiss) tap(dismiss)
    })
    expect(dismissInstall).toHaveBeenCalledOnce()
  })
})
