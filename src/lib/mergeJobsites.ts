import type { Jobsite } from '../types'
import { normalizeName } from './normalize'

export function mergeDriveJobsites(
  local: readonly Jobsite[],
  remoteFolders: readonly { id: string; name: string }[],
  now: number,
  createId: () => string,
): Jobsite[] {
  const next = local.map((jobsite) => ({ ...jobsite }))
  for (const folder of remoteFolders) {
    const byId = next.find((jobsite) => jobsite.driveFolderId === folder.id)
    const byName = next.find((jobsite) => normalizeName(jobsite.name) === normalizeName(folder.name) || (jobsite.driveFolderName != null && normalizeName(jobsite.driveFolderName) === normalizeName(folder.name)))
    const match = byId ?? byName
    if (match) {
      match.driveFolderId = folder.id
      match.driveFolderName = folder.name
      continue
    }
    next.push({
      id: createId(),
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
