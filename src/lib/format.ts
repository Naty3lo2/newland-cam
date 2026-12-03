export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatWhen(timestamp: number, now = Date.now()): string {
  const delta = Math.max(0, now - timestamp)
  if (delta < 60_000) return 'Just now'
  if (delta < 3_600_000) {
    const minutes = Math.floor(delta / 60_000)
    return `${minutes} min ago`
  }
  if (delta < 86_400_000) {
    const hours = Math.floor(delta / 3_600_000)
    return `${hours} hr ago`
  }
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function queueSummary(counts: {
  queued: number
  uploading: number
  failed: number
  done: number
  duplicate: number
  draft: number
  cancelled?: number
}): string {
  const parts: string[] = []
  if (counts.done > 0) parts.push(`${counts.done} in Drive`)
  if (counts.duplicate > 0) parts.push(`${counts.duplicate} already in Drive`)
  if (counts.failed > 0) parts.push(`${counts.failed} failed`)
  if (counts.cancelled) parts.push(`${counts.cancelled} cancelled`)
  if (counts.uploading > 0) parts.push(`${counts.uploading} sending`)
  const waiting = counts.queued + counts.draft
  if (waiting > 0) parts.push(`${waiting} waiting`)
  return parts.length > 0 ? parts.join(' · ') : 'Nothing waiting'
}

const PENDING_STATUSES = new Set(['draft', 'queued', 'uploading', 'failed', 'cancelled'])

/** Photos and notes that are not in Drive yet. Done and duplicate rows are not pending. */
export function pendingUploadCount(uploads: readonly { status: string }[]): number {
  return uploads.filter((item) => PENDING_STATUSES.has(item.status)).length
}

export function uploadStatusLabel(input: {
  status: 'draft' | 'queued' | 'uploading' | 'done' | 'failed' | 'duplicate' | 'cancelled'
  connected: boolean
  online: boolean
  error: string | null
  progress: number
  retryAfter: number | null
  now?: number
  progressKnown?: boolean
  needsDriveAuth?: boolean
  attempts?: number
}): string {
  const now = input.now ?? Date.now()
  if (input.status === 'done') return 'Uploaded successfully'
  if (input.status === 'duplicate') return 'Already in this jobsite'
  if (input.status === 'failed') return 'Upload failed — Retry'
  if (input.status === 'cancelled') return 'Cancelled. The photo stays on this phone.'
  if (input.status === 'uploading') {
    if (!input.progressKnown || input.progress <= 0) return 'Preparing upload'
    const percent = Math.round(input.progress * 100)
    if (percent <= 0) return 'Preparing upload'
    return `Sending — ${Math.min(100, percent)}%`
  }
  if (input.status === 'draft') return 'Not sent yet'
  if (input.needsDriveAuth || input.error === 'Google Drive reconnection required') {
    return 'Google Drive reconnection required'
  }
  if (!input.connected) return 'Waiting for connection. Google Drive is not connected.'
  if (!input.online) return 'Waiting for connection'
  if ((input.attempts ?? 0) > 0 || (input.retryAfter != null && input.retryAfter > now)) return 'Retrying'
  return 'Queued'
}

/**
 * The "saved on this phone" line is only for a blob we just read back.
 * `verified` must be the count of ids whose `getBlob` returned a non-empty blob.
 */
export function savedOnPhoneMessage(
  kind: 'photos' | 'note',
  verified: number,
  requested: number,
  jobsiteName?: string,
): string | null {
  if (requested <= 0 || verified !== requested || verified <= 0) return null
  if (kind === 'note') {
    const name = jobsiteName?.trim() || 'this job'
    return `Note saved on this phone for ${name}. It is not in Drive yet.`
  }
  return `Saved ${verified} on this phone. Nothing is marked sent until Google Drive is connected.`
}
