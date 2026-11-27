import { DriveAuthError } from './queuePolicy'

export async function fetchGoogleEmail(accessToken: string): Promise<string> {
  let response: Response
  try {
    response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  } catch {
    throw new Error('Could not reach Google to confirm this account.')
  }
  if (response.status === 401) throw new DriveAuthError()
  if (!response.ok) throw new Error('Could not read the Google account email.')
  const data = (await response.json()) as { email?: string }
  if (!data.email) {
    throw new Error('Google did not return an email address. Allow email access and try again.')
  }
  return data.email
}

export function revokeToken(token: string): void {
  const google = window.google?.accounts?.oauth2
  if (google) {
    try {
      google.revoke(token)
      return
    } catch {
      /* fall through to the HTTP revoke */
    }
  }
  void fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `token=${encodeURIComponent(token)}`,
  }).catch(() => undefined)
}
