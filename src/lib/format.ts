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
}): string {
  const parts: string[] = []
  if (counts.done > 0) parts.push(`${counts.done} in Drive`)
  if (counts.duplicate > 0) parts.push(`${counts.duplicate} already in Drive`)
  if (counts.failed > 0) parts.push(`${counts.failed} failed`)
  if (counts.uploading > 0) parts.push(`${counts.uploading} sending`)
  const waiting = counts.queued + counts.draft
  if (waiting > 0) parts.push(`${waiting} waiting`)
  return parts.length > 0 ? parts.join(' · ') : 'Nothing waiting'
}

export function uploadStatusLabel(input: {
  status: 'draft' | 'queued' | 'uploading' | 'done' | 'failed' | 'duplicate'
  connected: boolean
  online: boolean
  error: string | null
  progress: number
  retryAfter: number | null
  now?: number
}): string {
  const now = input.now ?? Date.now()
  if (input.status === 'done') return 'In Google Drive'
  if (input.status === 'duplicate') return 'Already in this jobsite'
  if (input.status === 'failed') return input.error || 'Failed. The file is still on this phone.'
  if (input.status === 'uploading') return `Sending ${Math.round(input.progress * 100)}%`
  if (input.status === 'draft') return 'Not sent yet'
  if (!input.connected) return 'On this phone · Google Drive is not connected'
  if (!input.online) return 'On this phone · offline'
  if (input.retryAfter != null && input.retryAfter > now) return 'Will retry shortly'
  return 'Waiting to send'
}
