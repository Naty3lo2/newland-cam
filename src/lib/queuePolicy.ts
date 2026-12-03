export class DriveAuthError extends Error {
  constructor(message = 'Google Drive sign-in expired.') {
    super(message)
    this.name = 'DriveAuthError'
  }
}

export class NetworkError extends Error {
  constructor(message = 'Could not reach Google Drive.') {
    super(message)
    this.name = 'NetworkError'
  }
}

/** The attempt made no progress, or the Drive request did not answer in time. */
export class StalledError extends Error {
  constructor(message = 'The upload stalled. The photo stays on this phone.') {
    super(message)
    this.name = 'StalledError'
  }
}

/** The person stopped this attempt. The file stays on the phone for a later retry. */
export class CancelledError extends Error {
  constructor(message = 'Upload cancelled. The photo stays on this phone.') {
    super(message)
    this.name = 'CancelledError'
  }
}

/**
 * Automatic tries before the row is marked failed.
 * A crash counts. A manual Retry starts this count over.
 * Tries 1, 2, and 3 wait and try again. Try 4 is saved as failed.
 */
export const MAX_AUTO_ATTEMPTS = 3

export class DriveRequestError extends Error {
  readonly status: number
  readonly body: string

  constructor(status: number, body: string) {
    super(plainDriveError(status, body))
    this.name = 'DriveRequestError'
    this.status = status
    this.body = body.slice(0, 800)
  }
}

export function plainDriveError(status: number, body: string): string {
  if (status === 401) return 'Google Drive sign-in expired. Reconnect, then retry.'
  if (status === 403) {
    return 'Google blocked Drive access. Confirm the Drive API is enabled, this account is allowed on the consent screen, and Drive permission stayed checked.'
  }
  if (status === 404) return 'That Drive folder is missing. Retry and Newland Cam will look it up again.'
  if (status === 429) return 'Google Drive is busy. The photo stays on this phone and will retry.'
  if (status >= 500) return 'Google Drive had a server error. The photo stays on this phone.'
  if (status === 400 && /modifiedTime/i.test(body)) {
    return 'Google Drive rejected the capture time. Retrying without it.'
  }
  return `Upload failed (${status}). The photo stays on this phone.`
}

export type QueueDecision = {
  status: 'queued' | 'failed' | 'cancelled'
  attempts: number
  retryAfter: number | null
  error: string
  stop: boolean
  authExpired: boolean
}

const BACKOFF_MS = [5_000, 15_000, 45_000]

function isTransient(error: unknown): boolean {
  if (error instanceof NetworkError) return true
  if (error instanceof StalledError) return true
  if (error instanceof TypeError) return true
  if (error instanceof DriveRequestError) return error.status === 429 || error.status >= 500
  return false
}

export function classifyUploadError(error: unknown, nextAttempts: number, now: number): QueueDecision {
  if (error instanceof CancelledError) {
    return {
      status: 'cancelled',
      attempts: Math.max(0, nextAttempts - 1),
      retryAfter: null,
      error: 'Cancelled. The photo stays on this phone.',
      stop: false,
      authExpired: false,
    }
  }
  if (error instanceof DriveAuthError) {
    return {
      status: 'queued',
      attempts: Math.max(0, nextAttempts - 1),
      retryAfter: null,
      error: 'Google Drive reconnection required',
      stop: true,
      authExpired: true,
    }
  }
  if (isTransient(error) && nextAttempts <= MAX_AUTO_ATTEMPTS) {
    const delay = BACKOFF_MS[nextAttempts - 1] ?? 45_000
    const message = error instanceof Error ? error.message : 'Could not reach Google Drive.'
    return {
      status: 'queued',
      attempts: nextAttempts,
      retryAfter: now + delay,
      error: message,
      stop: true,
      authExpired: false,
    }
  }
  const message = error instanceof Error ? error.message : 'Upload failed.'
  return {
    status: 'failed',
    attempts: nextAttempts,
    retryAfter: null,
    error: message,
    stop: false,
    authExpired: false,
  }
}
