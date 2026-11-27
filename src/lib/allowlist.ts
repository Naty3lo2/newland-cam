export function parseAllowlist(raw: string | undefined | null): string[] {
  if (!raw) return []
  const seen = new Set<string>()
  for (const part of raw.split(/[,;\n]/)) {
    const email = part.trim().toLowerCase()
    if (!email || !email.includes('@')) continue
    seen.add(email)
  }
  return [...seen]
}

export function isEmailAllowed(email: string, allowlist: readonly string[]): boolean {
  if (allowlist.length === 0) return false
  return allowlist.includes(email.trim().toLowerCase())
}

export function isDriveConfigured(clientId: string | undefined | null): boolean {
  return (clientId ?? '').trim().length > 0
}

export function driveRootName(override: string | undefined | null, fallback: string): string {
  const value = (override ?? '').trim()
  return value || fallback
}
