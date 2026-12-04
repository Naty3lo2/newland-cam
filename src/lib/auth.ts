import { brand } from '../config/brand'
import { activeStorageKey, previewDriveBlockMessage } from '../config/environment'
import { allowedEmails, companyDriveRoot, driveConfigured, googleClientId } from './env'
import { fetchGoogleEmail, revokeToken } from './googleAccount'
import { buildAuthRedirectUrl, hasDriveScope, isTokenFresh, oauthRedirectUri, parseOAuthHash, randomState } from './oauth'

const storageKey = activeStorageKey()
const STATE_KEY = `${storageKey}.oauth-state`
const SESSION_KEY = `${storageKey}.session`
const EMAIL_KEY = `${storageKey}.session.email`
const EXPIRED_KEY = `${storageKey}.session.expired`
const SILENT_REDIRECT_KEY = `${storageKey}.silent-redirect-at`

export type StoredSession = {
  accessToken: string
  expiresAt: number
  email: string
  scope: string
}

type TokenClient = {
  requestAccessToken: (override?: { prompt?: '' | 'select_account' | 'consent' }) => void
}

export type GooglePrompt = '' | 'select_account' | 'consent'

type TokenResponse = {
  access_token?: string
  expires_in?: number
  scope?: string
  error?: string
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            hint?: string
            callback: (response: TokenResponse) => void
            error_callback?: (error: { type?: string; message?: string }) => void
          }) => TokenClient
          revoke: (token: string, done?: () => void) => void
        }
      }
    }
  }
}

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches
}

export function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

export function currentRedirectUri(): string {
  return oauthRedirectUri(window.location.href)
}

export function loadSession(now = Date.now()): StoredSession | null {
  const raw = localStorage.getItem(SESSION_KEY)
  if (!raw) return null
  try {
    const session = JSON.parse(raw) as StoredSession
    if (!session.accessToken || !session.email || !session.expiresAt) return null
    if (!isTokenFresh(session.expiresAt, now)) {
      localStorage.removeItem(SESSION_KEY)
      localStorage.setItem(EXPIRED_KEY, '1')
      return null
    }
    localStorage.removeItem(EXPIRED_KEY)
    return session
  } catch {
    localStorage.removeItem(SESSION_KEY)
    return null
  }
}

/** Email from the current session, or the last signed-in account after expiry. */
export function loginHint(): string | null {
  const raw = localStorage.getItem(SESSION_KEY)
  if (raw) {
    try {
      const session = JSON.parse(raw) as StoredSession
      if (session.email?.includes('@')) return session.email
    } catch {
      /* fall through */
    }
  }
  const saved = localStorage.getItem(EMAIL_KEY)
  return saved && saved.includes('@') ? saved : null
}

/** Read expiry without dropping an expired token. Drive calls still use loadSession. */
export function peekSession(): StoredSession | null {
  const raw = localStorage.getItem(SESSION_KEY)
  if (!raw) return null
  try {
    const session = JSON.parse(raw) as StoredSession
    if (!session.accessToken || !session.expiresAt || !session.email) return null
    return session
  } catch {
    return null
  }
}

export function loadExpiredEmail(): string | null {
  if (localStorage.getItem(EXPIRED_KEY) !== '1') return null
  const raw = localStorage.getItem(EMAIL_KEY)
  return raw && raw.includes('@') ? raw : null
}

export function saveSession(session: StoredSession): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  localStorage.setItem(EMAIL_KEY, session.email)
  localStorage.removeItem(EXPIRED_KEY)
}

export function clearSession(): void {
  const current = localStorage.getItem(SESSION_KEY)
  if (current) {
    try {
      const session = JSON.parse(current) as StoredSession
      if (session.accessToken) revokeToken(session.accessToken)
    } catch {
      /* already unreadable */
    }
  }
  localStorage.removeItem(SESSION_KEY)
  localStorage.removeItem(EMAIL_KEY)
  localStorage.removeItem(EXPIRED_KEY)
}

export function markSessionExpired(): void {
  const current = localStorage.getItem(SESSION_KEY)
  if (current) {
    try {
      const session = JSON.parse(current) as StoredSession
      if (session.email) localStorage.setItem(EMAIL_KEY, session.email)
    } catch {
      /* ignore */
    }
  }
  localStorage.removeItem(SESSION_KEY)
  localStorage.setItem(EXPIRED_KEY, '1')
}

let pendingRedirect: ReturnType<typeof parseOAuthHash> | null = null

export function captureRedirectResult(): void {
  if (!window.location.hash) return
  const expected = sessionStorage.getItem(STATE_KEY)
  const result = parseOAuthHash(window.location.hash, expected)
  if (result.type === 'none') return
  sessionStorage.removeItem(STATE_KEY)
  const clean = new URL(window.location.href)
  clean.hash = ''
  window.history.replaceState(window.history.state, '', clean.toString())
  pendingRedirect = result
}

export function takeRedirectResult(): ReturnType<typeof parseOAuthHash> | null {
  const result = pendingRedirect
  pendingRedirect = null
  return result
}

export function startRedirectSignIn(options?: {
  prompt?: 'select_account' | 'consent' | null
  loginHint?: string | null
}): void {
  if (previewDriveBlockMessage()) return
  const state = randomState()
  sessionStorage.setItem(STATE_KEY, state)
  const url = buildAuthRedirectUrl({
    clientId: googleClientId(),
    redirectUri: currentRedirectUri(),
    scope: brand.oauthScopes.join(' '),
    state,
    prompt: options?.prompt === undefined ? 'select_account' : options.prompt,
    loginHint: options?.loginHint,
  })
  if (options?.prompt === null) sessionStorage.setItem(SILENT_REDIRECT_KEY, String(Date.now()))
  window.location.assign(url)
}

export function silentRedirectAttemptedAt(): number | null {
  const raw = sessionStorage.getItem(SILENT_REDIRECT_KEY)
  if (!raw) return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

export function clearSilentRedirectAttempt(): void {
  sessionStorage.removeItem(SILENT_REDIRECT_KEY)
}

function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Google sign-in could not be loaded.'))
    document.head.appendChild(script)
  })
}

export async function requestGoogleToken(
  prompt: GooglePrompt,
  hint?: string | null,
): Promise<
  | { type: 'token'; accessToken: string; expiresIn: number; scope: string }
  | { type: 'redirect' }
  | { type: 'silent-failed' }
> {
  const blocked = previewDriveBlockMessage()
  if (blocked) throw new Error(blocked)
  if (!driveConfigured()) throw new Error('Google Drive is not configured.')
  if (allowedEmails().length === 0) throw new Error('No allowed emails are configured.')
  const silent = prompt === ''
  if (isStandalone()) {
    startRedirectSignIn({ prompt: silent ? null : prompt, loginHint: hint })
    return { type: 'redirect' }
  }
  try {
    await loadGis()
  } catch {
    if (silent) return { type: 'silent-failed' }
    startRedirectSignIn({ prompt, loginHint: hint })
    return { type: 'redirect' }
  }
  const oauth = window.google?.accounts?.oauth2
  if (!oauth) {
    if (silent) return { type: 'silent-failed' }
    startRedirectSignIn({ prompt, loginHint: hint })
    return { type: 'redirect' }
  }
  return new Promise((resolve, reject) => {
    let settled = false
    let timer = 0
    const finish = (result: 'token' | 'redirect' | 'silent-failed' | 'reject', error?: Error, token?: TokenResponse) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      if (result === 'reject') {
        reject(error ?? new Error('Google sign-in failed.'))
        return
      }
      if (result === 'silent-failed') {
        resolve({ type: 'silent-failed' })
        return
      }
      if (result === 'redirect') {
        resolve({ type: 'redirect' })
        return
      }
      resolve({
        type: 'token',
        accessToken: token?.access_token ?? '',
        expiresIn: token?.expires_in ?? 3600,
        scope: token?.scope ?? '',
      })
    }
    timer = window.setTimeout(() => finish(silent ? 'silent-failed' : 'reject', new Error('Google sign-in timed out.')), 8_000)
    const client = oauth.initTokenClient({
      client_id: googleClientId(),
      scope: brand.oauthScopes.join(' '),
      hint: hint || undefined,
      callback: (response) => {
        if (response.error || !response.access_token) {
          if (silent) finish('silent-failed')
          else finish('reject', new Error(response.error || 'Google did not return an access token.'))
          return
        }
        finish('token', undefined, response)
      },
      error_callback: (error) => {
        if (!silent && error.type === 'popup_failed_to_open') {
          startRedirectSignIn({ prompt: prompt || 'select_account', loginHint: hint })
          finish('redirect')
          return
        }
        if (silent) {
          finish('silent-failed')
          return
        }
        if (error.type === 'popup_closed') {
          finish('reject', new Error('Sign-in window closed.'))
          return
        }
        finish('reject', new Error(error.message || 'Google sign-in failed.'))
      },
    })
    client.requestAccessToken({ prompt })
  })
}

export async function acceptAccessToken(
  accessToken: string,
  expiresIn: number,
  scope: string,
): Promise<{ ok: true; session: StoredSession } | { ok: false; reason: 'scope' | 'denied'; email?: string }> {
  const blocked = previewDriveBlockMessage()
  if (blocked) {
    revokeToken(accessToken)
    throw new Error(blocked)
  }
  if (!hasDriveScope(scope)) {
    revokeToken(accessToken)
    return { ok: false, reason: 'scope' }
  }
  const email = await fetchGoogleEmail(accessToken)
  if (!allowedEmails().includes(email.trim().toLowerCase())) {
    revokeToken(accessToken)
    return { ok: false, reason: 'denied', email }
  }
  const session: StoredSession = {
    accessToken,
    expiresAt: Date.now() + expiresIn * 1000,
    email,
    scope,
  }
  saveSession(session)
  return { ok: true, session }
}

export function companyRootLabel(): string {
  return companyDriveRoot()
}
