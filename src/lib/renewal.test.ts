import { describe, expect, it } from 'vitest'
import { buildAuthRedirectUrl } from './oauth'
import {
  RENEW_LEAD_MS,
  decideRenewal,
  silentRedirectBounced,
  tokenNeedsRenewal,
  uploadQueueAfterAuth,
  type RenewAction,
} from './renewal'

const hint = 'ryan@example.com'
const now = 1_000_000

function decide(overrides: Partial<Parameters<typeof decideRenewal>[0]> = {}): RenewAction {
  return decideRenewal({
    now,
    expiresAt: now + 30 * 60_000,
    hint,
    standalone: false,
    foreground: true,
    recording: false,
    unsavedText: false,
    silentFailed: false,
    missingScope: false,
    cause: 'proactive',
    ...overrides,
  })
}

describe('silent renewal decisions', () => {
  it('tries quietly in the five minutes before expiry and not before', () => {
    expect(tokenNeedsRenewal(now + RENEW_LEAD_MS + 1, now)).toBe('valid')
    expect(decide({ expiresAt: now + RENEW_LEAD_MS + 60_000 })).toEqual({ type: 'none' })
    expect(decide({ expiresAt: now + 4 * 60_000 })).toEqual({ type: 'silent-gis', hint })
    expect(decide({ expiresAt: now + 4 * 60_000, standalone: true })).toEqual({ type: 'silent-redirect', hint })
  })

  it('never renews or shows Reconnect during recording or unsaved text', () => {
    expect(decide({ cause: 'unauthorized', expiresAt: null, recording: true })).toEqual({ type: 'wait' })
    expect(decide({ cause: 'expired', expiresAt: null, unsavedText: true, standalone: true })).toEqual({ type: 'wait' })
    expect(decide({ cause: 'foreground', expiresAt: null, recording: true })).toEqual({ type: 'wait' })
    expect(decide({ cause: 'proactive', expiresAt: now + 60_000, unsavedText: true })).toEqual({ type: 'wait' })
  })

  it('does not redirect while the app is in the background', () => {
    expect(decide({ cause: 'proactive', expiresAt: now + 60_000, foreground: false })).toEqual({ type: 'none' })
    expect(decide({ cause: 'unauthorized', expiresAt: null, foreground: false, standalone: true })).toEqual({ type: 'wait' })
  })

  it('falls back to Reconnect only after silent renewal fails', () => {
    expect(decide({ cause: 'unauthorized', expiresAt: null, silentFailed: true })).toEqual({
      type: 'reconnect',
      prompt: 'select_account',
    })
    expect(decide({ cause: 'expired', expiresAt: null, missingScope: true })).toEqual({
      type: 'reconnect',
      prompt: 'consent',
    })
    expect(decide({ cause: 'expired', expiresAt: null, hint: null })).toEqual({
      type: 'reconnect',
      prompt: 'select_account',
    })
    expect(decide({ cause: 'user', missingScope: true })).toEqual({ type: 'reconnect', prompt: 'consent' })
    expect(decide({ cause: 'user' })).toEqual({ type: 'reconnect', prompt: 'select_account' })
  })

  it('treats a silent iPhone redirect that returns immediately as a failure', () => {
    expect(silentRedirectBounced(now - 5_000, now, false)).toBe(true)
    expect(silentRedirectBounced(now - 5_000, now, true)).toBe(false)
    expect(silentRedirectBounced(now - 60_000, now, false)).toBe(false)
  })

  it('omits prompt on a silent redirect and still sends the saved email', () => {
    const silent = buildAuthRedirectUrl({
      clientId: 'client',
      redirectUri: 'https://naty3lo2.github.io/newland-cam/',
      scope: 'https://www.googleapis.com/auth/drive',
      state: 'abc',
      prompt: null,
      loginHint: hint,
    })
    expect(silent).not.toContain('prompt=')
    expect(silent).toContain('login_hint=ryan%40example.com')
    const interactive = buildAuthRedirectUrl({
      clientId: 'client',
      redirectUri: 'https://naty3lo2.github.io/newland-cam/',
      scope: 'https://www.googleapis.com/auth/drive',
      state: 'abc',
      prompt: 'select_account',
      loginHint: hint,
    })
    expect(interactive).toContain('prompt=select_account')
    expect(interactive).toContain('login_hint=ryan%40example.com')
  })

  it('retries the upload queue after renewal and leaves it queued otherwise', () => {
    expect(uploadQueueAfterAuth('renewed')).toBe('retry')
    expect(uploadQueueAfterAuth('deferred')).toBe('leave-queued')
    expect(uploadQueueAfterAuth('redirecting')).toBe('leave-queued')
    expect(uploadQueueAfterAuth('reconnect')).toBe('leave-queued')
  })
})
