import type { Jobsite } from '../types'
import { parseJobId, type RemoteJobFolder } from './jobFolderMeta'
import { normalizeName } from './normalize'

function idTaken(jobs: readonly { id: string }[], id: string, except?: { id: string }): boolean {
  return jobs.some((job) => job !== except && job.id === id)
}

export function mergeDriveJobsites(
  local: readonly Jobsite[],
  remoteFolders: readonly RemoteJobFolder[],
  now: number,
  createId: () => string,
): Jobsite[] {
  const next = local.map((jobsite) => ({ ...jobsite }))
  for (const folder of remoteFolders) {
    const byId = next.find((jobsite) => jobsite.driveFolderId === folder.id)
    const byName = next.find((jobsite) => normalizeName(jobsite.name) === normalizeName(folder.name) || (jobsite.driveFolderName != null && normalizeName(jobsite.driveFolderName) === normalizeName(folder.name)))
    const match = byId ?? byName
    const stable = parseJobId(folder.appProperties)
    if (match) {
      match.driveFolderId = folder.id
      match.driveFolderName = folder.name
      if (stable && stable !== match.id && !idTaken(next, stable, match)) match.id = stable
      continue
    }
    next.push({
      id: stable && !idTaken(next, stable) ? stable : createId(),
      name: folder.name,
      address: '',
      latitude: null,
      longitude: null,
      driveFolderId: folder.id,
      driveFolderName: folder.name,
      createdAt: now,
      lastUsedAt: now,
    })
  }
  return next
}

/** Local ids that merge replaced with the id stored on the Drive folder. */
export function stableIdChanges(
  before: readonly { id: string; name: string; driveFolderId: string | null }[],
  after: readonly { id: string; name: string; driveFolderId: string | null }[],
): { from: string; to: string }[] {
  const used = new Set<string>()
  const changes: { from: string; to: string }[] = []
  for (const next of after) {
    const prev = before.find((job) => {
      if (used.has(job.id)) return false
      if (next.driveFolderId && job.driveFolderId === next.driveFolderId) return true
      if (job.id === next.id) return true
      if (!job.driveFolderId && normalizeName(job.name) === normalizeName(next.name)) return true
      return false
    })
    if (!prev) continue
    used.add(prev.id)
    if (prev.id !== next.id) changes.push({ from: prev.id, to: next.id })
  }
  return changes
}

export function remapJobsiteId<T extends string | null>(id: T, changes: readonly { from: string; to: string }[]): T {
  if (!id) return id
  const change = changes.find((item) => item.from === id)
  return (change ? change.to : id) as T
}
