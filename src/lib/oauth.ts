import { brand } from '../config/brand'

/** Exact redirect the production build sends. Must match Google Cloud character for character. */
export const GITHUB_PAGES_ORIGIN = 'https://naty3lo2.github.io'
export const GITHUB_PAGES_REDIRECT_URI = 'https://naty3lo2.github.io/newland-cam/'
/** Exact redirect for local dev, including when the page was opened as 127.0.0.1. */
export const LOCAL_REDIRECT_URI = 'http://localhost:4731/'

/**
 * Google compares this string to Authorized redirect URIs.
 * Pages always returns the subpath with a trailing slash, even from index.html or a missing slash.
 */
export function oauthRedirectUri(href: string): string {
  const url = new URL(href)
  if (url.hostname === 'naty3lo2.github.io') return GITHUB_PAGES_REDIRECT_URI
  if ((url.hostname === 'localhost' || url.hostname === '127.0.0.1') && url.port === '4731') {
    return LOCAL_REDIRECT_URI
  }
  url.hash = ''
  url.search = ''
  return url.toString()
}

export type OauthHashResult =
  | { type: 'none' }
  | { type: 'success'; accessToken: string; expiresIn: number; scope: string }
  | { type: 'error'; error: string; description: string }
  | { type: 'state_mismatch' }

export function parseOAuthHash(fragment: string, expectedState: string | null): OauthHashResult {
  const raw = fragment.startsWith('#') ? fragment.slice(1) : fragment
  if (!raw) return { type: 'none' }
  const params = new URLSearchParams(raw)
  const error = params.get('error')
  const accessToken = params.get('access_token')
  if (!error && !accessToken) return { type: 'none' }
  const state = params.get('state')
  if (!expectedState || state !== expectedState) return { type: 'state_mismatch' }
  if (error) {
    return { type: 'error', error, description: params.get('error_description') ?? '' }
  }
  const expiresIn = Number(params.get('expires_in') ?? '3600')
  return {
    type: 'success',
    accessToken: accessToken ?? '',
    expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600,
    scope: params.get('scope') ?? '',
  }
}

export function hasDriveScope(scope: string): boolean {
  const granted = new Set(scope.split(/[\s+]+/).filter(Boolean))
  return granted.has(brand.oauthScopes[0])
}

export function isTokenFresh(expiresAt: number, now = Date.now(), skewMs = 60_000): boolean {
  return now < expiresAt - skewMs
}

export function randomState(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
