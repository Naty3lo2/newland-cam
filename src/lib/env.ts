import { brand } from '../config/brand'
import { PREVIEW_DRIVE_ROOT_DEFAULT } from '../config/previewIdentity'
import { driveRootName, isDriveConfigured, parseAllowlist } from './allowlist'

export function googleClientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim()
}

export function driveConfigured(): boolean {
  return isDriveConfigured(googleClientId())
}

export function allowedEmails(): string[] {
  if (import.meta.env.VITE_APP_ENV === 'preview') {
    return parseAllowlist(import.meta.env.VITE_PREVIEW_ALLOWED_EMAILS)
  }
  return parseAllowlist(import.meta.env.VITE_ALLOWED_EMAILS)
}

export function companyDriveRoot(): string {
  if (import.meta.env.VITE_APP_ENV === 'preview') {
    return driveRootName(import.meta.env.VITE_PREVIEW_DRIVE_ROOT_NAME, PREVIEW_DRIVE_ROOT_DEFAULT)
  }
  return driveRootName(import.meta.env.VITE_DRIVE_ROOT_NAME, brand.driveRootFolder)
}
