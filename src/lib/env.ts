import { brand } from '../config/brand'
import { driveRootName, isDriveConfigured, parseAllowlist } from './allowlist'

export function googleClientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim()
}

export function driveConfigured(): boolean {
  return isDriveConfigured(googleClientId())
}

export function allowedEmails(): string[] {
  return parseAllowlist(import.meta.env.VITE_ALLOWED_EMAILS)
}

export function companyDriveRoot(): string {
  return driveRootName(import.meta.env.VITE_DRIVE_ROOT_NAME, brand.driveRootFolder)
}
