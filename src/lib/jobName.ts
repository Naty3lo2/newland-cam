import { normalizeName } from './normalize'

export const JOB_TYPES = ['Bathroom', 'Kitchen', 'Addition', 'ADU', 'Remodel'] as const
export type JobType = (typeof JOB_TYPES)[number]

export const NOTE_TYPES = [
  { slug: 'site-walk', label: 'Site walk' },
  { slug: 'measurements', label: 'Measurements' },
  { slug: 'client-ask', label: 'Client ask' },
  { slug: 'scope-change', label: 'Scope change' },
  { slug: 'progress', label: 'Progress' },
] as const

export type NoteTypeSlug = (typeof NOTE_TYPES)[number]['slug']

export type JobNameParts = {
  month: string
  client: string
  street: string
  type: JobType
}

const JOB_NAME =
  /^(\d{4}-\d{2})\s+(.+?)\s+-\s+(.+?)\s+-\s+(Bathroom|Kitchen|Addition|ADU|Remodel)$/

export function currentJobMonth(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${date.getFullYear()}-${month}`
}

export function isJobType(value: string): value is JobType {
  return (JOB_TYPES as readonly string[]).includes(value)
}

export function parseJobName(name: string): JobNameParts | null {
  const match = name.trim().match(JOB_NAME)
  if (!match?.[1] || !match[2] || !match[3] || !match[4] || !isJobType(match[4])) return null
  return { month: match[1], client: match[2].trim(), street: match[3].trim(), type: match[4] }
}

/** Preview line for the job form. Type stays called out until one is picked. */
export function jobNamePreview(input: { client: string; street: string; type: string; month: string }): string {
  if (input.client.trim() && input.street.trim() && input.type.trim()) return buildJobName(input)
  const hints: string[] = []
  if (!input.type.trim()) hints.push('Type is required.')
  if (!input.client.trim() || !input.street.trim()) hints.push('Name appears when the client and street are filled in.')
  return hints.join(' ')
}

/** `2026-11 Bodkin - 616 Sunset Dr - ADU` */
export function buildJobName(input: { month: string; client: string; street: string; type: string }): string {
  const month = input.month.trim()
  const client = input.client.trim().replace(/\s+/g, ' ')
  const street = input.street.trim().replace(/\s+/g, ' ')
  const type = input.type.trim()
  return `${month} ${client} - ${street} - ${type}`
}

export function noteTypeBySlug(slug: string | null | undefined): (typeof NOTE_TYPES)[number] | null {
  return NOTE_TYPES.find((item) => item.slug === slug) ?? null
}

function levenshtein(left: string, right: string): number {
  if (left === right) return 0
  if (!left.length) return right.length
  if (!right.length) return left.length
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1
      current[j] = Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost)
    }
    previous = current
  }
  return previous[right.length] ?? Math.max(left.length, right.length)
}

/** 1 is the same name. Month-only differences still score high. */
export function jobNameSimilarity(a: string, b: string): number {
  const left = normalizeName(a)
  const right = normalizeName(b)
  if (!left || !right) return 0
  if (left === right) return 1
  const distance = levenshtein(left, right)
  return 1 - distance / Math.max(left.length, right.length)
}

export type SimilarJob = { id: string; name: string; exact: boolean }

/**
 * Names to compare against: jobs on this phone, plus Drive folder names that
 * are not already represented by the job being edited.
 */
export function jobNamePool(
  local: readonly { id: string; name: string; driveFolderName?: string | null }[],
  driveFolderNames: readonly string[],
  ignoreId: string | null,
): { id: string; name: string }[] {
  const ignored = local.find((job) => job.id === ignoreId)
  const skip = new Set<string>()
  if (ignored) {
    skip.add(normalizeName(ignored.name))
    if (ignored.driveFolderName) skip.add(normalizeName(ignored.driveFolderName))
  }
  const pool: { id: string; name: string }[] = []
  for (const job of local) {
    if (job.id === ignoreId) continue
    pool.push({ id: job.id, name: job.name })
  }
  for (const name of driveFolderNames) {
    const key = normalizeName(name)
    if (!key || skip.has(key)) continue
    if (pool.some((item) => normalizeName(item.name) === key)) continue
    pool.push({ id: `drive:${key}`, name })
  }
  return pool
}

/**
 * Warn before saving a job whose name is the same or nearly the same as one
 * already on the phone. Exact matches should be blocked. Near matches are a warning.
 */
export function findSimilarJob(
  name: string,
  jobs: readonly { id: string; name: string }[],
  ignoreId: string | null,
): SimilarJob | null {
  const want = normalizeName(name)
  if (!want) return null
  let best: { job: SimilarJob; score: number } | null = null
  for (const job of jobs) {
    if (job.id === ignoreId) continue
    if (normalizeName(job.name) === want) return { id: job.id, name: job.name, exact: true }
    const score = jobNameSimilarity(name, job.name)
    if (score >= 0.82 && (!best || score > best.score)) {
      best = { job: { id: job.id, name: job.name, exact: false }, score }
    }
  }
  return best?.job ?? null
}
