import { describe, expect, it } from 'vitest'
import { ICON_CACHE_ID } from './appIcon'
import { brand } from './brand'
import { previewDriveBlockMessage, previewIsolationFailures, resolveAppEnv } from './environment'
import {
  PREVIEW_APP_NAME_DEFAULT,
  PREVIEW_DRIVE_ROOT_DEFAULT,
  PREVIEW_MANIFEST_ID,
  PREVIEW_THEME_COLOR,
  databaseNameFor,
  documentTitleFor,
  previewRibbonText,
  previewSettings,
  pwaIdentity,
  storageKeyFor,
} from './previewIdentity'

const productionPwa = {
  base: '/newland-cam/',
  cacheId: ICON_CACHE_ID,
  manifestId: '/newland-cam/',
  manifestName: `${brand.appName} — ${brand.companyName}`,
  manifestShortName: brand.appName,
  themeColor: brand.colors.background,
  iconVersion: '2',
  appTitle: brand.appName,
  storageKey: brand.storageKey,
}

describe('preview config', () => {
  it('defaults app env to production', () => {
    expect(resolveAppEnv(undefined)).toBe('production')
    expect(resolveAppEnv('')).toBe('production')
    expect(resolveAppEnv('something-else')).toBe('production')
    expect(resolveAppEnv('preview')).toBe('preview')
  })

  it('differs from production in storage, database, cache, manifest, and Drive root', () => {
    const preview = previewSettings({
      productionStorageKey: brand.storageKey,
      productionCacheId: ICON_CACHE_ID,
    })
    expect(preview.storageKey).toBe(`${brand.storageKey}-preview`)
    expect(preview.storageKey).not.toBe(brand.storageKey)
    expect(databaseNameFor('preview', brand.storageKey)).toBe(preview.storageKey)
    expect(databaseNameFor('production', brand.storageKey)).toBe(brand.storageKey)
    expect(preview.cacheId).not.toBe(ICON_CACHE_ID)
    expect(preview.manifestId).toBe(PREVIEW_MANIFEST_ID)
    expect(preview.manifestId).not.toBe('/newland-cam/')
    expect(preview.manifestName).toBe(PREVIEW_APP_NAME_DEFAULT)
    expect(preview.manifestShortName).toBe(PREVIEW_APP_NAME_DEFAULT)
    expect(preview.manifestName).not.toBe(productionPwa.manifestName)
    expect(preview.driveRootFolder).toBe(PREVIEW_DRIVE_ROOT_DEFAULT)
    expect(preview.driveRootFolder).not.toBe(brand.driveRootFolder)
    expect(preview.themeColor).toBe(PREVIEW_THEME_COLOR)
    expect(preview.themeColor).not.toBe(brand.colors.background)
  })

  it('lets a future company override the preview names', () => {
    const preview = previewSettings({
      appName: 'Other Cam Preview',
      storageKey: 'other-cam-preview',
      driveRoot: 'Other Cam PREVIEW — TEST ONLY',
      themeColor: '#112233',
      productionStorageKey: 'other-cam',
      productionCacheId: 'other-cam-icons-2',
    })
    expect(preview.appName).toBe('Other Cam Preview')
    expect(preview.storageKey).toBe('other-cam-preview')
    expect(preview.driveRootFolder).toBe('Other Cam PREVIEW — TEST ONLY')
    expect(preview.themeColor).toBe('#112233')
  })

  it('keeps production PWA identity byte-for-byte and swaps it for preview', () => {
    expect(pwaIdentity({ mode: 'production', production: productionPwa })).toEqual({
      base: '/newland-cam/',
      cacheId: ICON_CACHE_ID,
      manifestId: '/newland-cam/',
      manifestName: productionPwa.manifestName,
      manifestShortName: brand.appName,
      themeColor: brand.colors.background,
      iconVersion: '2',
      appTitle: brand.appName,
    })
    const preview = pwaIdentity({ mode: 'preview', production: productionPwa })
    expect(preview.base).toBe('/')
    expect(preview.cacheId).not.toBe(ICON_CACHE_ID)
    expect(preview.manifestId).not.toBe(productionPwa.manifestId)
    expect(preview.manifestName).toBe(PREVIEW_APP_NAME_DEFAULT)
    expect(preview.manifestShortName).toBe(PREVIEW_APP_NAME_DEFAULT)
    expect(preview.themeColor).not.toBe(brand.colors.background)
    expect(preview.appTitle).toBe(PREVIEW_APP_NAME_DEFAULT)
  })

  it('refuses Drive when the preview folder, storage, or allowlist is unsafe', () => {
    expect(
      previewIsolationFailures({
        previewRoot: PREVIEW_DRIVE_ROOT_DEFAULT,
        productionRoot: brand.driveRootFolder,
        previewStorageKey: `${brand.storageKey}-preview`,
        productionStorageKey: brand.storageKey,
        allowlist: ['person@example.com'],
      }),
    ).toEqual([])
    expect(
      previewIsolationFailures({
        previewRoot: brand.driveRootFolder,
        productionRoot: brand.driveRootFolder,
        previewStorageKey: brand.storageKey,
        productionStorageKey: brand.storageKey,
        allowlist: [],
      }).length,
    ).toBe(3)
    expect(
      previewIsolationFailures({
        previewRoot: brand.driveRootFolder.toUpperCase(),
        productionRoot: brand.driveRootFolder,
        previewStorageKey: `${brand.storageKey}-preview`,
        productionStorageKey: brand.storageKey,
        allowlist: ['person@example.com'],
      })[0],
    ).toMatch(/folder name matches/i)
    expect(previewDriveBlockMessage()).toBeNull()
  })

  it('shows the ribbon and preview title only for the preview build', () => {
    expect(previewRibbonText('production')).toBeNull()
    expect(previewRibbonText('preview')).toBe('PREVIEW — TEST ONLY')
    expect(documentTitleFor('production', PREVIEW_APP_NAME_DEFAULT, brand.appName)).toBe(brand.appName)
    expect(documentTitleFor('preview', PREVIEW_APP_NAME_DEFAULT, brand.appName)).toBe(PREVIEW_APP_NAME_DEFAULT)
    expect(storageKeyFor('production', brand.storageKey)).toBe(brand.storageKey)
    expect(storageKeyFor('preview', brand.storageKey)).not.toBe(brand.storageKey)
  })
})
