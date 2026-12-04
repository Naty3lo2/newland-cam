/**
 * Preview names and ids. Nothing here is Newland-specific.
 * A future company overrides these with VITE_PREVIEW_* at build time.
 * The Cloudflare project name and the public URL are GitHub environment
 * variables, not constants in this file, so a taken name can be changed
 * without editing the app.
 */

export const PREVIEW_APP_NAME_DEFAULT = 'CUB³D Cam Preview'
export const PREVIEW_DRIVE_ROOT_DEFAULT = 'CUB³D Cam PREVIEW — TEST ONLY'
export const PREVIEW_THEME_COLOR = '#9a3412'
export const PREVIEW_MANIFEST_ID = '/?env=preview'
export const PREVIEW_RIBBON_TEXT = 'PREVIEW — TEST ONLY'
export const PREVIEW_ICON_VERSION = 'preview-1'

export type PreviewSettings = {
  appName: string
  storageKey: string
  driveRootFolder: string
  themeColor: string
  cacheId: string
  manifestId: string
  manifestName: string
  manifestShortName: string
  iconVersion: string
}

function trimmed(value: string | undefined | null): string {
  return (value ?? '').trim()
}

export function previewSettings(input: {
  appName?: string | null
  storageKey?: string | null
  driveRoot?: string | null
  themeColor?: string | null
  productionStorageKey: string
  productionCacheId: string
}): PreviewSettings {
  const appName = trimmed(input.appName) || PREVIEW_APP_NAME_DEFAULT
  const storageKey = trimmed(input.storageKey) || `${input.productionStorageKey}-preview`
  let cacheId = `${storageKey}-icons-1`
  if (cacheId === input.productionCacheId) cacheId = `${cacheId}-preview`
  return {
    appName,
    storageKey,
    driveRootFolder: trimmed(input.driveRoot) || PREVIEW_DRIVE_ROOT_DEFAULT,
    themeColor: trimmed(input.themeColor) || PREVIEW_THEME_COLOR,
    cacheId,
    manifestId: PREVIEW_MANIFEST_ID,
    manifestName: appName,
    manifestShortName: appName,
    iconVersion: PREVIEW_ICON_VERSION,
  }
}

export type PwaIdentity = {
  base: string
  cacheId: string
  manifestId: string
  manifestName: string
  manifestShortName: string
  themeColor: string
  iconVersion: string
  appTitle: string
}

/**
 * Production mode returns the production values unchanged.
 * Preview mode swaps the base, manifest, cache, theme, and title.
 */
export function pwaIdentity(input: {
  mode: string
  production: PwaIdentity & { storageKey: string }
  env?: {
    appName?: string | null
    storageKey?: string | null
    themeColor?: string | null
  }
}): PwaIdentity {
  if (input.mode !== 'preview') {
    return {
      base: input.production.base,
      cacheId: input.production.cacheId,
      manifestId: input.production.manifestId,
      manifestName: input.production.manifestName,
      manifestShortName: input.production.manifestShortName,
      themeColor: input.production.themeColor,
      iconVersion: input.production.iconVersion,
      appTitle: input.production.appTitle,
    }
  }
  const preview = previewSettings({
    appName: input.env?.appName,
    storageKey: input.env?.storageKey,
    themeColor: input.env?.themeColor,
    productionStorageKey: input.production.storageKey,
    productionCacheId: input.production.cacheId,
  })
  return {
    base: '/',
    cacheId: preview.cacheId,
    manifestId: preview.manifestId,
    manifestName: preview.manifestName,
    manifestShortName: preview.manifestShortName,
    themeColor: preview.themeColor,
    iconVersion: preview.iconVersion,
    appTitle: preview.appName,
  }
}

export function storageKeyFor(
  appEnv: string | undefined | null,
  productionKey: string,
  override?: string | null,
): string {
  if ((appEnv ?? '').trim() !== 'preview') return productionKey
  return previewSettings({
    storageKey: override,
    productionStorageKey: productionKey,
    productionCacheId: '',
  }).storageKey
}

/** IndexedDB name. Preview uses the preview storage key. Production uses the brand key. */
export function databaseNameFor(
  appEnv: string | undefined | null,
  productionKey: string,
  override?: string | null,
): string {
  return storageKeyFor(appEnv, productionKey, override)
}

export function documentTitleFor(appEnv: string | undefined | null, previewName: string, productionTitle: string): string {
  return (appEnv ?? '').trim() === 'preview' ? previewName : productionTitle
}

export function previewRibbonText(appEnv: string | undefined | null): string | null {
  return (appEnv ?? '').trim() === 'preview' ? PREVIEW_RIBBON_TEXT : null
}
