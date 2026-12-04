import { useEffect, useRef, useState, type ComponentType } from 'react'
import { Image, Mic, RotateCcw } from 'lucide-react'
import { resolveTag } from '../config/brand'
import { getBlob } from '../lib/db'
import { formatBytes, queueSummary, uploadStatusLabel } from '../lib/format'
import { isRetryAllEligible } from '../lib/uploadQueue'
import type { UploadMeta } from '../types'
import { useApp } from '../state/useApp'

function useTapGuard(): (action: () => void | Promise<void>) => void {
  const locked = useRef(false)
  return (action) => {
    if (locked.current) return
    locked.current = true
    void Promise.resolve(action()).finally(() => {
      locked.current = false
    })
  }
}

export function UploadsScreen() {
  const { uploads, auth, online, retry, retryAll, cancelUpload, removeUpload, clearFinished, openDraftReview, copySavedNote, shareSavedNote } =
    useApp()
  const guardRetryAll = useTapGuard()
  const counts = {
    draft: uploads.filter((item) => item.status === 'draft').length,
    queued: uploads.filter((item) => item.status === 'queued').length,
    uploading: uploads.filter((item) => item.status === 'uploading').length,
    failed: uploads.filter((item) => item.status === 'failed').length,
    cancelled: uploads.filter((item) => item.status === 'cancelled').length,
    done: uploads.filter((item) => item.status === 'done').length,
    duplicate: uploads.filter((item) => item.status === 'duplicate').length,
  }
  const connected = auth.status === 'signed_in'
  const drafts = uploads.filter((item) => item.status === 'draft')
  const active = uploads.filter(
    (item) => item.status === 'queued' || item.status === 'uploading' || item.status === 'failed' || item.status === 'cancelled',
  )
  const finished = uploads.filter((item) => item.status === 'done' || item.status === 'duplicate')
  const retryAllCount = uploads.filter((item) => isRetryAllEligible(item, new Set())).length

  return (
    <div className="flex flex-col pt-4 pb-6">
      <p className="text-[11px] font-medium tracking-[0.18em] text-[var(--nc-sage)]">ON THIS PHONE</p>
      <h1 className="mt-1 text-[32px] font-semibold tracking-tight">Uploads</h1>
      <p className="mt-1 text-[14px] text-[var(--nc-muted)]" data-testid="queue-summary">
        {queueSummary(counts)}
      </p>

      {uploads.length === 0 ? (
        <div className="mt-6 rounded-[22px] bg-[var(--nc-card)] px-4 py-8 text-center">
          <p className="text-[16px] font-medium">Nothing in the queue</p>
          <p className="mt-2 text-[14px] leading-snug text-[var(--nc-muted)]">
            Photos you take or dump line up here, then move into the jobsite folder in Google Drive.
          </p>
          {!connected && (
            <p className="mt-3 text-[14px] leading-snug text-[var(--nc-warn)]">
              They will not be marked uploaded until Drive is connected.
            </p>
          )}
        </div>
      ) : (
        <>
          {drafts.length > 0 && (
            <button
              type="button"
              onClick={() => void openDraftReview()}
              className="pressable mt-5 min-h-12 rounded-2xl bg-[var(--nc-gold)] text-[15px] font-semibold text-[var(--nc-gold-ink)]"
            >
              Review {drafts.length} unsent photo{drafts.length === 1 ? '' : 's'}
            </button>
          )}
          {retryAllCount > 0 && (
            <button
              type="button"
              data-testid="retry-all"
              onClick={() => guardRetryAll(() => retryAll())}
              className="pressable mt-3 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--nc-card)] text-[15px] font-semibold"
            >
              <RotateCcw size={16} aria-hidden />
              Retry all
            </button>
          )}
          <ul className="mt-4 flex flex-col gap-2">
            {[...active, ...drafts, ...finished].map((item) => (
              <UploadRow
                key={item.id}
                item={item}
                connected={connected}
                online={online}
                onRetry={() => void retry(item.id)}
                onCancel={() => void cancelUpload(item.id)}
                onRemove={() => void removeUpload(item.id)}
                onCopy={() => void copySavedNote(item.id)}
                onShare={() => void shareSavedNote(item.id)}
              />
            ))}
          </ul>
          {finished.length > 0 && (
            <button type="button" onClick={() => void clearFinished()} className="mt-4 text-[14px] font-medium text-[var(--nc-muted)]">
              Clear finished
            </button>
          )}
        </>
      )}
      <PreviewToolsSlot />
    </div>
  )
}

function PreviewToolsSlot() {
  const [Panel, setPanel] = useState<ComponentType | null>(null)
  useEffect(() => {
    if (import.meta.env.VITE_APP_ENV !== 'preview') return
    let cancelled = false
    void import('./PreviewTestTools').then((mod) => {
      if (!cancelled) setPanel(() => mod.PreviewTestTools)
    })
    return () => {
      cancelled = true
    }
  }, [])
  if (import.meta.env.VITE_APP_ENV !== 'preview' || !Panel) return null
  return <Panel />
}

function UploadRow({
  item,
  connected,
  online,
  onRetry,
  onCancel,
  onRemove,
  onCopy,
  onShare,
}: {
  item: UploadMeta
  connected: boolean
  online: boolean
  onRetry: () => void
  onCancel: () => void
  onRemove: () => void
  onCopy: () => void
  onShare: () => void
}) {
  const guardRetry = useTapGuard()
  const label = uploadStatusLabel({
    status: item.status,
    connected,
    online,
    error: item.error,
    progress: item.progress,
    retryAfter: item.retryAfter,
    progressKnown: item.progressKnown,
    needsDriveAuth: item.needsDriveAuth,
    attempts: item.attempts,
  })
  const canRetry = item.status === 'failed' || item.status === 'cancelled' || item.status === 'queued'
  const canCancel = item.status === 'uploading' || item.status === 'queued'
  const showProgress = item.status === 'uploading' && item.progressKnown === true && item.progress > 0
  return (
    <li className="flex gap-3 rounded-2xl bg-[var(--nc-card)] p-3" data-testid={`upload-${item.status}`}>
      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl">
        {item.kind === 'note' ? (
          <div className="grid h-full w-full place-items-center bg-[var(--nc-card-2)] text-[var(--nc-gold)]">
            <Mic size={18} aria-hidden />
          </div>
        ) : (
          <LazyThumb id={item.id} keep={item.keepBlob} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold">{item.jobsiteName ?? 'No jobsite'}</p>
        <p className="truncate text-[12px] text-[var(--nc-muted)]">
          {item.kind === 'note' ? (item.mimeType.startsWith('audio/') ? 'Voice recording' : 'Jobsite note') : resolveTag(item.tag)} · {formatBytes(item.byteSize)}
        </p>
        <p
          data-testid="upload-label"
          className={`mt-1 text-[13px] leading-snug ${item.status === 'failed' ? 'text-[var(--nc-danger)]' : 'text-[var(--nc-muted)]'}`}
        >
          {label}
        </p>
        {showProgress && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--nc-card-2)]">
            <div className="h-full bg-[var(--nc-gold)]" style={{ width: `${Math.round(item.progress * 100)}%` }} />
          </div>
        )}
        {(canRetry || canCancel) && (
          <div className="mt-2 flex gap-4">
            {canRetry && (
              <button
                type="button"
                data-testid="retry-upload"
                onClick={() => guardRetry(onRetry)}
                className="text-[13px] font-semibold text-[var(--nc-gold)]"
              >
                Retry
              </button>
            )}
            {canCancel && (
              <button type="button" data-testid="cancel-upload" onClick={onCancel} className="text-[13px] font-semibold text-[var(--nc-gold)]">
                Cancel
              </button>
            )}
          </div>
        )}
        <button type="button" data-testid="remove-upload" onClick={onRemove} className="mt-2 text-[13px] font-semibold text-[var(--nc-muted)]">
          Remove
        </button>
        {item.kind === 'note' && item.mimeType.startsWith('text/') && (
          <div className="mt-2 flex gap-4">
            <button type="button" data-testid="copy-note" onClick={onCopy} className="text-[13px] font-semibold text-[var(--nc-gold)]">
              Copy
            </button>
            <button type="button" data-testid="share-note" onClick={onShare} className="text-[13px] font-semibold text-[var(--nc-gold)]">
              Share
            </button>
          </div>
        )}
      </div>
    </li>
  )
}

function LazyThumb({ id, keep }: { id: string; keep: boolean }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!keep) return
    let created = ''
    let cancelled = false
    void getBlob(id).then((blob) => {
      if (!blob || cancelled) return
      created = URL.createObjectURL(blob)
      setUrl(created)
    })
    return () => {
      cancelled = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [id, keep])
  if (!url || failed) {
    return (
      <div className="grid h-full w-full place-items-center bg-[var(--nc-card-2)] text-[var(--nc-muted)]">
        <Image size={18} aria-hidden />
      </div>
    )
  }
  return <img src={url} alt="" className="h-full w-full object-cover" onError={() => setFailed(true)} />
}
