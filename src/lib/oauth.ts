import { brand } from '../config/brand'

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
