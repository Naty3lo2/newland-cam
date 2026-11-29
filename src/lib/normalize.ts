const DASHES = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g

/** Case-insensitive folder match that treats dash variants as the same character. */
export function normalizeName(value: string): string {
  return value.normalize('NFKC').replace(DASHES, '-').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
}

export function cleanFolderName(value: string): string {
  let cleaned = ''
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    cleaned += char === '\\' || char === '/' || code < 32 ? ' ' : char
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, 120)
}

const GENERIC_WORDS = new Set([
  'general',
  'construction',
  'company',
  'builders',
  'building',
  'contractor',
  'contractors',
  'inc',
  'llc',
  'ltd',
  'co',
  'the',
  'and',
  'jobs',
  'group',
])

/**
 * A distinctive word to use in a Drive `name contains` query.
 * The full folder name is still compared locally, so this is only a search hint.
 */
export function driveNameSearchToken(name: string): string {
  const words = name
    .split(/\s+/)
    .map((word) => word.replace(/[^a-z0-9]/gi, ''))
    .filter((word) => word.length >= 4)
  const unique = words.filter((word) => !GENERIC_WORDS.has(word.toLowerCase()))
  const pool = unique.length > 0 ? unique : words
  if (pool.length === 0) return name.trim()
  return [...pool].sort((a, b) => b.length - a.length || a.localeCompare(b))[0] ?? name.trim()
}

export function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

export function chooseExistingFolder<T extends { id: string; name: string }>(
  folders: readonly T[],
  desiredName: string,
): T | null {
  const want = normalizeName(desiredName)
  if (!want) return null
  const matches = folders.filter((folder) => normalizeName(folder.name) === want)
  if (matches.length === 0) return null
  return matches.find((folder) => folder.name === desiredName) ?? matches[0] ?? null
}

/** The old folder name for a photo that had no Before / Progress / After tag. */
export const LEGACY_UNTAGGED_FOLDER = 'Uncategorized'

/**
 * True when this company's untagged folder is no longer named Uncategorized.
 * Matching ignores capital letters and surrounding spaces, same as other folder names.
 */
export function defaultTagReplacesUncategorized(defaultTag: string): boolean {
  return normalizeName(defaultTag) !== normalizeName(LEGACY_UNTAGGED_FOLDER)
}

export type UntaggedFolderPlan = { action: 'skip' } | { action: 'rename'; folderId: string } | { action: 'leave' }

/**
 * Decide what to do with a direct child named Uncategorized.
 * Rename only when the new default folder is missing. Both folders means leave them.
 */
export function planUntaggedFolderRename(
  folders: readonly { id: string; name: string }[],
  defaultTag: string,
): UntaggedFolderPlan {
  if (!defaultTagReplacesUncategorized(defaultTag)) return { action: 'skip' }
  const legacy = chooseExistingFolder(folders, LEGACY_UNTAGGED_FOLDER)
  const current = chooseExistingFolder(folders, defaultTag)
  if (legacy && !current) return { action: 'rename', folderId: legacy.id }
  return { action: 'leave' }
}
