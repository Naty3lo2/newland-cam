import { brand, type Tag } from '../config/brand'
import type { UploadMeta } from '../types'

export function photoFolderNames(root: string, jobs: string, jobsite: string, tag: string): string[] {
  return [root, jobs, jobsite, tag]
}

export function noteFolderNames(root: string, jobs: string, jobsite: string, notes: string): string[] {
  return [root, jobs, jobsite, notes]
}

export function pickRootFolder(
  candidates: readonly { id: string; name: string; hasJobs: boolean }[],
  rootName: string,
): { id: string; warning: string | null } | null {
  if (candidates.length === 0) return null
  if (candidates.length === 1) {
    const only = candidates[0]
    if (!only) return null
    return { id: only.id, warning: null }
  }
  const withJobs = candidates.find((candidate) => candidate.hasJobs)
  if (withJobs) {
    return {
      id: withJobs.id,
      warning: `Found ${candidates.length} “${rootName}” folders. Using the one that already contains ${brand.jobsFolderName}.`,
    }
  }
  const first = candidates[0]
  if (!first) return null
  return {
    id: first.id,
    warning: `Found ${candidates.length} “${rootName}” folders. Using one of them. Rename the extras in Drive so photos stay together.`,
  }
}

export function photoDescription(item: UploadMeta): string {
  const gps =
    item.latitude != null && item.longitude != null
      ? `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)} (${item.gpsSource})`
      : 'none'
  return [
    `${brand.appName} photo`,
    `Captured: ${item.capturedAtLocal} (camera clock)`,
    `Jobsite: ${item.jobsiteName ?? ''}`,
    `Tag: ${item.tag}`,
    `GPS: ${gps}`,
    `SHA-256: ${item.contentHash}`,
  ].join('\n')
}

export function noteDescription(item: UploadMeta): string {
  return [
    `${brand.appName} jobsite note`,
    `Written: ${item.capturedAtLocal}`,
    `Jobsite: ${item.jobsiteName ?? ''}`,
    `SHA-256: ${item.contentHash}`,
  ].join('\n')
}

/** `Site walk — 2026-11-27 5:40 PM — 2026-11 Bodkin - 616 Sunset Dr - ADU` */
export function noteHeading(input: { noteTypeLabel: string; whenLabel: string; jobsiteName: string }): string {
  return `${input.noteTypeLabel} — ${input.whenLabel} — ${input.jobsiteName}`
}

export function noteFileText(input: {
  jobsiteName: string
  capturedAtLocal: string
  text: string
  audioFilenames?: readonly string[]
  noteTypeLabel?: string | null
  whenLabel?: string | null
}): string {
  const transcript = input.text.trim()
  if (input.noteTypeLabel) {
    const heading = noteHeading({
      noteTypeLabel: input.noteTypeLabel,
      whenLabel: input.whenLabel?.trim() || input.capturedAtLocal,
      jobsiteName: input.jobsiteName,
    })
    return [heading, '', transcript, ''].join('\n')
  }
  const lines: string[] = [
    `${brand.appName} jobsite note`,
    `Jobsite: ${input.jobsiteName}`,
    `Written: ${input.capturedAtLocal}`,
  ]
  for (const name of input.audioFilenames ?? []) lines.push(`Audio: ${name}`)
  lines.push('', transcript, '')
  return lines.join('\n')
}

/**
 * Metadata for a private Drive file. Never includes a permission change.
 * `modifiedTime` is sent only when we have a real timestamp with a timezone.
 */
export function driveFileMetadata(
  item: UploadMeta,
  parents: readonly string[],
  jobsiteFolderId: string,
): Record<string, unknown> {
  const appProperties: Record<string, string> = {
    contentHash: item.contentHash,
    jobsiteFolderId,
    capturedAt: item.capturedAtIso ?? item.capturedAtLocal,
    source: brand.storageKey,
    kind: item.kind,
  }
  if (item.kind === 'photo') appProperties.tag = item.tag
  if (item.latitude != null && item.longitude != null) {
    appProperties.gps = `${item.latitude},${item.longitude}`
  }
  const metadata: Record<string, unknown> = {
    name: item.filename,
    parents: [...parents],
    description: item.kind === 'note' ? noteDescription(item) : photoDescription(item),
    appProperties,
  }
  if (item.capturedAtIso) metadata.modifiedTime = item.capturedAtIso
  return metadata
}

export function metadataWithoutModifiedTime(metadata: Record<string, unknown>): Record<string, unknown> {
  const next = { ...metadata }
  delete next.modifiedTime
  return next
}

export function tagForFolder(tag: Tag): string {
  return tag
}
