export type AuthStatus =
  | 'unconfigured'
  | 'needs_allowlist'
  | 'preview_blocked'
  | 'signed_out'
  | 'signing_in'
  | 'signed_in'
  | 'denied'
  | 'expired'
  | 'missing_scope'

export type ConnectionBanner = {
  tone: 'warn' | 'info' | 'danger'
  title: string
  body: string
  action: 'connect' | 'reconnect' | null
}

export function connectionBanner(status: AuthStatus, detail?: string | null): ConnectionBanner | null {
  switch (status) {
    case 'signed_in':
      return null
    case 'signing_in':
      return {
        tone: 'info',
        title: 'Opening Google…',
        body: 'Finish sign-in in the Google window. Photos stay on this phone either way.',
        action: null,
      }
    case 'unconfigured':
      return {
        tone: 'warn',
        title: 'Google Drive is not connected yet',
        body: 'Photos stay on this phone. Nothing is marked as sent until a Google Client ID is added.',
        action: null,
      }
    case 'needs_allowlist':
      return {
        tone: 'warn',
        title: 'No Google accounts are allowed yet',
        body: 'Set VITE_ALLOWED_EMAILS to the people who may open Newland Cam, then rebuild.',
        action: null,
      }
    case 'preview_blocked':
      return {
        tone: 'danger',
        title: 'Preview will not use Google Drive',
        body:
          detail ||
          'This preview build is not isolated from production. Photos stay on this phone. Nothing is sent.',
        action: null,
      }
    case 'signed_out':
      return {
        tone: 'info',
        title: 'Connect Google Drive to send photos',
        body: 'Until then, photos and notes stay in the queue on this phone.',
        action: 'connect',
      }
    case 'expired':
      return {
        tone: 'warn',
        title: 'Google Drive sign-in expired',
        body: 'Reconnect to keep sending. Queued photos are still on this phone.',
        action: 'reconnect',
      }
    case 'denied':
      return {
        tone: 'danger',
        title: 'This Google account is not on the list',
        body: 'Newland Cam only continues for the emails in VITE_ALLOWED_EMAILS. No files were changed.',
        action: 'connect',
      }
    case 'missing_scope':
      return {
        tone: 'danger',
        title: 'Google Drive access was not allowed',
        body: 'Reconnect and leave Drive checked. Folder matching and uploads both need it.',
        action: 'reconnect',
      }
    default:
      return null
  }
}
