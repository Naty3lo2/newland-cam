/**
 * @vitest-environment happy-dom
 */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { brand } from '../config/brand'
import { BrandHeader } from './BrandHeader'
import { MainStage } from './MainStage'

const api = vi.hoisted(() => ({
  tab: 'camera' as 'camera' | 'jobs' | 'uploads',
  connection: null,
  activeJobsite: null,
  selectionSource: null,
  nearby: null,
  useNearby: () => undefined,
  tag: null,
  toggleTag: () => undefined,
  geo: { status: 'idle' as const },
  takePhotos: () => undefined,
  dumpPhotos: () => undefined,
  openJobsites: () => undefined,
  openVoice: () => undefined,
  installHint: false,
  dismissInstall: () => undefined,
  jobsites: [] as [],
  selectJobsite: () => undefined,
  openEditJobsite: () => undefined,
  openAddJobsite: () => undefined,
  setTab: () => undefined,
  auth: { status: 'unconfigured' as const },
  signIn: () => undefined,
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

describe('BrandHeader', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    api.tab = 'camera'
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

  it('renders the logo, name, and subtitle from the company config', async () => {
    await render(<BrandHeader />)

    const logo = host.querySelector('[data-testid="brand-header-logo"]')
    const name = host.querySelector('[data-testid="brand-header-name"]')
    const subtitle = host.querySelector('[data-testid="brand-header-subtitle"]')
    const photo = host.querySelector('[data-testid="brand-header-image"]')
    const source = host.querySelector('source')
    const header = host.querySelector('[data-testid="brand-header"]')
    const media = host.querySelector('.brand-header__media')

    expect(logo?.getAttribute('src')).toContain(brand.logo)
    expect(name?.textContent).toBe(brand.appName)
    expect(subtitle?.textContent).toBe(brand.subtitle)
    expect(source?.getAttribute('srcset')).toContain(brand.headerImage)
    expect(source?.getAttribute('type')).toBe('image/webp')
    expect(photo?.getAttribute('src')).toContain(brand.headerImageFallback)
    expect(header?.getAttribute('style')).toContain('--nc-header-gradient: 90%')
    expect(media?.querySelector('.brand-header__scrim')).not.toBeNull()
    expect(media?.querySelector('.brand-header__fg')).toBeNull()
    expect(host.querySelector('.brand-header__fg')).not.toBeNull()
  })

  it('uses a plain plate and text when a company leaves out the photo and the logo', async () => {
    await render(
      <BrandHeader
        config={{
          logo: null,
          headerImage: null,
          headerImageFallback: '   ',
          appName: 'North Cam',
          subtitle: '',
          backgroundColor: '#111111',
        }}
      />,
    )

    const header = host.querySelector('[data-testid="brand-header"]')
    expect(host.querySelector('[data-testid="brand-header-logo"]')).toBeNull()
    expect(host.querySelector('[data-testid="brand-header-image"]')).toBeNull()
    expect(host.querySelector('.brand-header__media')).toBeNull()
    expect(host.querySelector('[data-testid="brand-header-name"]')?.textContent).toBe('North Cam')
    expect(host.querySelector('[data-testid="brand-header-subtitle"]')).toBeNull()
    expect(header?.getAttribute('style')).toContain('--nc-header-bg: #111111')
    expect(header?.getAttribute('style')).toContain('--nc-header-gradient: 85%')
  })

  it('shows the header on Camera, Jobs, and Uploads', async () => {
    await render(<MainStage />)
    expect(host.querySelector('[data-testid="brand-header"]')).not.toBeNull()
    expect(host.textContent).toContain('Take Photos')
    expect(host.textContent).not.toContain(brand.appNameShort)

    api.tab = 'jobs'
    await render(<MainStage />)
    expect(host.querySelector('[data-testid="brand-header"]')).not.toBeNull()
    expect(host.querySelector('h1')?.textContent).toBe('Jobs')

    api.tab = 'uploads'
    await render(<MainStage />)
    expect(host.querySelector('[data-testid="brand-header"]')).not.toBeNull()
    expect(host.querySelector('h1')?.textContent).toBe('Uploads')
  })
})
