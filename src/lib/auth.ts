import { brand } from '../config/brand'
import { allowedEmails, companyDriveRoot, driveConfigured, googleClientId } from './env'
import { fetchGoogleEmail, revokeToken } from './googleAccount'
import { hasDriveScope, isTokenFresh, parseOAuthHash, randomState } from './oauth'

const STATE_KEY = `${brand.storageKey}.oauth-state`
const SESSION_KEY = `${brand.storageKey}.session`
const EMAIL_KEY = `${brand.storageKey}.session.email`
const EXPIRED_KEY = `${brand.storageKey}.session.expired`

export type StoredSession = {
  accessToken: string
  expiresAt: number
  email: string
  scope: string
}

type TokenClient = {
  requestAccessToken: (override?: { prompt?: string }) => void
}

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
  const url = new URL(window.location.href)
  url.hash = ''
  url.search = ''
  return url.toString()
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

export function startRedirectSignIn(): void {
  const state = randomState()
  sessionStorage.setItem(STATE_KEY, state)
  const params = new URLSearchParams({
    client_id: googleClientId(),
    redirect_uri: currentRedirectUri(),
    response_type: 'token',
    scope: brand.oauthScopes.join(' '),
    include_granted_scopes: 'true',
    state,
    prompt: 'select_account',
  })
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`)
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

export async function requestGoogleToken(prompt: 'select_account' | 'consent'): Promise<
  | { type: 'token'; accessToken: string; expiresIn: number; scope: string }
  | { type: 'redirect' }
> {
  if (!driveConfigured()) throw new Error('Google Drive is not configured.')
  if (allowedEmails().length === 0) throw new Error('No allowed emails are configured.')
  if (isStandalone()) {
    startRedirectSignIn()
    return { type: 'redirect' }
  }
  try {
    await loadGis()
  } catch {
    startRedirectSignIn()
    return { type: 'redirect' }
  }
  const oauth = window.google?.accounts?.oauth2
  if (!oauth) {
    startRedirectSignIn()
    return { type: 'redirect' }
  }
  return new Promise((resolve, reject) => {
    let settled = false
    const client = oauth.initTokenClient({
      client_id: googleClientId(),
      scope: brand.oauthScopes.join(' '),
      callback: (response) => {
        if (settled) return
        settled = true
        if (response.error || !response.access_token) {
          reject(new Error(response.error || 'Google did not return an access token.'))
          return
        }
        resolve({
          type: 'token',
          accessToken: response.access_token,
          expiresIn: response.expires_in ?? 3600,
          scope: response.scope ?? '',
        })
      },
      error_callback: (error) => {
        if (settled) return
        if (error.type === 'popup_failed_to_open') {
          settled = true
          startRedirectSignIn()
          resolve({ type: 'redirect' })
          return
        }
        if (error.type === 'popup_closed') {
          settled = true
          reject(new Error('Sign-in window closed.'))
          return
        }
        settled = true
        reject(new Error(error.message || 'Google sign-in failed.'))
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
