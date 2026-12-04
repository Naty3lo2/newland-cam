import { parseAllowlist, driveRootName } from '../lib/allowlist'
import { normalizeName } from '../lib/normalize'
import { brand } from './brand'
import {
  PREVIEW_DRIVE_ROOT_DEFAULT,
  previewSettings,
  type PreviewSettings,
} from './previewIdentity'

export type AppEnvironmentName = 'production' | 'preview' | 'development'

export function resolveAppEnv(raw: string | undefined | null): AppEnvironmentName {
  const value = (raw ?? '').trim()
  if (value === 'preview' || value === 'development') return value
  return 'production'
}

/** Baked in at build time. Anything other than the preview build is production behavior. */
export const appEnv: AppEnvironmentName = resolveAppEnv(import.meta.env.VITE_APP_ENV)

export function isPreviewBuild(): boolean {
  return import.meta.env.VITE_APP_ENV === 'preview'
}

export function activePreviewSettings(): PreviewSettings {
  return previewSettings({
    appName: import.meta.env.VITE_PREVIEW_APP_NAME,
    storageKey: import.meta.env.VITE_PREVIEW_STORAGE_KEY,
    driveRoot: import.meta.env.VITE_PREVIEW_DRIVE_ROOT_NAME,
    themeColor: import.meta.env.VITE_PREVIEW_THEME_COLOR,
    productionStorageKey: brand.storageKey,
    productionCacheId: '',
  })
}

export function activeStorageKey(): string {
  if (import.meta.env.VITE_APP_ENV !== 'preview') return brand.storageKey
  return activePreviewSettings().storageKey
}

export function activeAppName(): string {
  if (import.meta.env.VITE_APP_ENV !== 'preview') return brand.appName
  return activePreviewSettings().appName
}

export type PreviewIsolationInput = {
  previewRoot: string
  productionRoot: string
  previewStorageKey: string
  productionStorageKey: string
  allowlist: readonly string[]
}

/**
 * Reasons the preview build must not touch Drive.
 * Folder names match the same way the app matches Drive folders.
 */
export function previewIsolationFailures(input: PreviewIsolationInput): string[] {
  const failures: string[] = []
  if (normalizeName(input.previewRoot) === normalizeName(input.productionRoot)) {
    failures.push(
      `The preview Drive folder name matches the production folder (${input.productionRoot}). Set VITE_PREVIEW_DRIVE_ROOT_NAME to a different name.`,
    )
  }
  if (input.previewStorageKey === input.productionStorageKey) {
    failures.push(
      `The preview storage name matches production (${input.productionStorageKey}). Set VITE_PREVIEW_STORAGE_KEY to a different name.`,
    )
  }
  if (input.allowlist.length === 0) {
    failures.push(
      'The preview allowlist is empty. Set VITE_PREVIEW_ALLOWED_EMAILS to the test Google account and rebuild.',
    )
  }
  return failures
}

function currentPreviewFailures(): string[] {
  if (import.meta.env.VITE_APP_ENV !== 'preview') return []
  return previewIsolationFailures({
    previewRoot: driveRootName(import.meta.env.VITE_PREVIEW_DRIVE_ROOT_NAME, PREVIEW_DRIVE_ROOT_DEFAULT),
    productionRoot: driveRootName(import.meta.env.VITE_DRIVE_ROOT_NAME, brand.driveRootFolder),
    previewStorageKey: activeStorageKey(),
    productionStorageKey: brand.storageKey,
    allowlist: parseAllowlist(import.meta.env.VITE_PREVIEW_ALLOWED_EMAILS),
  })
}

/** The reasons, without the leading sentence. Empty when Drive may be used. */
export function previewDriveFailureDetail(): string | null {
  const failures = currentPreviewFailures()
  if (failures.length === 0) return null
  return failures.join(' ')
}

/** Null when Drive may be used. A string when this preview build must refuse every Drive call. */
export function previewDriveBlockMessage(): string | null {
  const detail = previewDriveFailureDetail()
  if (!detail) return null
  return `Preview will not use Google Drive. ${detail}`
}
