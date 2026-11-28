/** Start a quiet renewal this long before the access token expires. */
export const RENEW_LEAD_MS = 5 * 60 * 1000
/** Treat the token as already due inside the same skew loadSession uses. */
export const RENEW_EXPIRY_SKEW_MS = 60_000
/** A silent iPhone redirect that comes straight back did not get a token. */
export const SILENT_REDIRECT_BOUNCE_MS = 20_000

export type RenewCause = 'proactive' | 'foreground' | 'expired' | 'unauthorized' | 'drive-action' | 'user'

export type RenewAction =
  | { type: 'none' }
  | { type: 'wait' }
  | { type: 'silent-gis'; hint: string }
  | { type: 'silent-redirect'; hint: string }
  | { type: 'reconnect'; prompt: 'select_account' | 'consent' }

export function tokenNeedsRenewal(expiresAt: number | null, now: number): 'valid' | 'due' | 'expired' {
  if (expiresAt == null) return 'expired'
  const left = expiresAt - now
  if (left <= RENEW_EXPIRY_SKEW_MS) return 'expired'
  if (left <= RENEW_LEAD_MS) return 'due'
  return 'valid'
}

export function silentRedirectBounced(attemptedAt: number | null, now: number, gotToken: boolean): boolean {
  if (gotToken || attemptedAt == null) return false
  return now - attemptedAt < SILENT_REDIRECT_BOUNCE_MS
}

/**
 * Whether to renew quietly, wait, or ask the user to reconnect.
 * Recording and unsaved text always wait. Reconnect is only after a silent try fails.
 */
export function decideRenewal(input: {
  now: number
  expiresAt: number | null
  hint: string | null
  standalone: boolean
  foreground: boolean
  recording: boolean
  unsavedText: boolean
  silentFailed: boolean
  missingScope: boolean
  cause: RenewCause
}): RenewAction {
  if (input.cause === 'user') {
    return { type: 'reconnect', prompt: input.missingScope ? 'consent' : 'select_account' }
  }
  if (input.recording || input.unsavedText) return { type: 'wait' }
  if (!input.foreground) {
    if (input.cause === 'proactive') return { type: 'none' }
    return { type: 'wait' }
  }
  if (input.silentFailed || input.missingScope) {
    return { type: 'reconnect', prompt: input.missingScope ? 'consent' : 'select_account' }
  }
  const freshness = tokenNeedsRenewal(input.expiresAt, input.now)
  const forced = input.cause === 'unauthorized' || input.cause === 'expired'
  const wantsWindow = input.cause === 'proactive' || input.cause === 'foreground' || input.cause === 'drive-action'
  const needsSilent = forced || freshness === 'expired' || (freshness === 'due' && wantsWindow)
  if (!needsSilent) return { type: 'none' }
  if (!input.hint) return { type: 'reconnect', prompt: 'select_account' }
  if (input.standalone) return { type: 'silent-redirect', hint: input.hint }
  return { type: 'silent-gis', hint: input.hint }
}

/** Uploads stay queued. They send again only after a renewal actually lands. */
export function uploadQueueAfterAuth(result: 'renewed' | 'deferred' | 'redirecting' | 'reconnect'): 'retry' | 'leave-queued' {
  return result === 'renewed' ? 'retry' : 'leave-queued'
}
