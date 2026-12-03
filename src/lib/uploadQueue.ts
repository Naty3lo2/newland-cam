import { resolveTag } from '../config/brand'
import type { Jobsite, UploadMeta } from '../types'
import { classifyUploadError, MAX_AUTO_ATTEMPTS } from './queuePolicy'
import { withAttempt, abortWith, ABORT_ATTEMPT, ABORT_CANCEL, errorForAbort } from './uploadTransfer'
import type { UploadLimits } from './uploadLimits'

export type SendOutcome = { driveFileId: string; duplicate: boolean }

export type QueueDeps = {
  listUploads: () => Promise<UploadMeta[]>
  putUpload: (item: UploadMeta) => Promise<void>
  getBlob: (id: string) => Promise<Blob | undefined>
  deleteBlob: (id: string) => Promise<void>
  deleteUpload: (id: string) => Promise<void>
  listJobsites: () => Promise<Jobsite[]>
  now: () => number
  limits: () => UploadLimits
  canSend: () => boolean
  send: (
    item: UploadMeta,
    blob: Blob,
    jobsite: Jobsite,
    onProgress: (value: number) => void,
    signal: AbortSignal,
  ) => Promise<SendOutcome>
  onUpdate: (item: UploadMeta) => void
  onRemoved: (id: string) => void
  /** Resolve true when a fresh Drive sign-in is ready. */
  onAuthExpired: () => Promise<boolean>
  scheduleRetry: (waitMs: number) => void
  /** Return false to leave the row on the phone. Successful rows can skip the question. */
  confirmRemove: (item: UploadMeta) => boolean
}

const MISSING_FILE = 'The file is missing on this phone. Take or dump it again.'
const MISSING_JOB = 'That jobsite is no longer on this phone.'

/**
 * An `uploading` row with no live attempt is from a closed or hung app.
 * It goes back to the queue, or to failed when the automatic tries are used up.
 * A live attempt is returned unchanged.
 */
export function recoverInterruptedUpload(item: UploadMeta, liveIds: ReadonlySet<string>): UploadMeta {
  if (item.status !== 'uploading') return item
  if (liveIds.has(item.id)) return item
  const attempts = item.attempts + 1
  const shared: UploadMeta = {
    ...item,
    attempts,
    progress: 0,
    progressKnown: false,
    retryAfter: null,
    needsDriveAuth: false,
  }
  if (attempts > MAX_AUTO_ATTEMPTS) {
    return {
      ...shared,
      status: 'failed',
      error: 'Upload failed — Retry',
    }
  }
  return {
    ...shared,
    status: 'queued',
    error: null,
  }
}

/** Failed, cancelled, and queued rows. A live or uploading row is left alone. Drafts are not sent from here. */
export function isRetryAllEligible(item: { id: string; status: string }, liveIds: ReadonlySet<string>): boolean {
  if (liveIds.has(item.id)) return false
  if (item.status === 'uploading') return false
  return item.status === 'failed' || item.status === 'cancelled' || item.status === 'queued'
}

function keptFields(item: UploadMeta, patch: Partial<UploadMeta>): UploadMeta {
  return { ...item, ...patch }
}

/**
 * One queue for the phone. `pump` sends one photo at a time.
 * `live` is the single-flight lock: recovery and a second pump cannot start the same id.
 */
export class UploadQueueController {
  private pumping = false
  private pumpAgain = false
  private recovery: Promise<void> | null = null
  private authHold = false
  private readonly live = new Map<string, AbortController>()
  private readonly removed = new Set<string>()
  private readonly retryLocks = new Set<string>()
  private retryAllLock = false
  private readonly deps: QueueDeps

  constructor(deps: QueueDeps) {
    this.deps = deps
  }

  isLive(id: string): boolean {
    return this.live.has(id)
  }

  releaseAuthHold(): void {
    this.authHold = false
  }

  /** Drop the sign-in hold so a fresh token can send the waiting rows. */
  async clearAuthHold(): Promise<void> {
    this.authHold = false
    const rows = await this.deps.listUploads()
    for (const item of rows) {
      if (!item.needsDriveAuth) continue
      const next = keptFields(item, { needsDriveAuth: false, error: null })
      await this.deps.putUpload(next)
      this.deps.onUpdate(next)
    }
  }

  /**
   * Requeue orphaned `uploading` rows, then pump.
   * Overlapping calls share one run, so two events cannot send the same photo twice.
   */
  recover(): Promise<void> {
    if (this.recovery) return this.recovery
    const run = this.runRecovery().finally(() => {
      this.recovery = null
    })
    this.recovery = run
    return run
  }

  private async runRecovery(): Promise<void> {
    const rows = await this.deps.listUploads()
    const liveIds = new Set(this.live.keys())
    for (const item of rows) {
      if (this.live.has(item.id)) continue
      const next = recoverInterruptedUpload(item, liveIds)
      if (next === item) continue
      if (this.live.has(item.id)) continue
      await this.deps.putUpload(next)
      if (this.live.has(item.id)) continue
      this.deps.onUpdate(next)
    }
    await this.pump()
  }

  async pump(): Promise<void> {
    if (this.pumping) {
      this.pumpAgain = true
      return
    }
    if (this.authHold || !this.deps.canSend()) return
    this.pumping = true
    try {
      for (;;) {
        if (this.authHold || !this.deps.canSend()) break
        const now = this.deps.now()
        const rows = await this.deps.listUploads()
        const next = rows
          .filter(
            (item) =>
              item.status === 'queued' &&
              item.jobsiteId &&
              !item.needsDriveAuth &&
              !this.live.has(item.id) &&
              (item.retryAfter == null || item.retryAfter <= now),
          )
          .sort((a, b) => a.createdAt - b.createdAt)[0]
        if (!next) break
        const stop = await this.sendOne(next)
        if (stop) break
      }
    } finally {
      this.pumping = false
      if (this.pumpAgain) {
        this.pumpAgain = false
        await this.pump()
      }
    }
  }

  /** True when the rest of this pass should stop (sign-in has to be renewed). */
  private async sendOne(next: UploadMeta): Promise<boolean> {
    const controller = new AbortController()
    this.live.set(next.id, controller)
    const claimed = keptFields(next, {
      tag: resolveTag(next.tag),
      status: 'uploading',
      progress: 0,
      progressKnown: false,
      error: null,
      needsDriveAuth: false,
    })
    let closed = false
    let writeChain: Promise<void> = Promise.resolve()
    const write = (item: UploadMeta) => {
      writeChain = writeChain.then(async () => {
        if (this.removed.has(next.id)) return
        if (closed && item.status === 'uploading') return
        await this.deps.putUpload(item)
        this.deps.onUpdate(item)
      })
      return writeChain
    }
    try {
      await write(claimed)
      const blob = await this.deps.getBlob(claimed.id)
      const jobsite = (await this.deps.listJobsites()).find((item) => item.id === claimed.jobsiteId)
      if (!blob || blob.size <= 0 || !jobsite || !claimed.jobsiteId) {
        const failed = keptFields(claimed, {
          status: 'failed',
          progress: 0,
          progressKnown: false,
          error: !blob || blob.size <= 0 ? MISSING_FILE : MISSING_JOB,
        })
        await write(failed)
        return false
      }
      let lastProgress = 0
      const work = this.deps.send(
        claimed,
        blob,
        jobsite,
        (value) => {
          if (closed || !(value > 0)) return
          const tick = this.deps.now()
          if (value < 1 && tick - lastProgress < 250) return
          lastProgress = tick
          void write(keptFields(claimed, { progress: value, progressKnown: true }))
        },
        controller.signal,
      )
      const result = await withAttempt(work, controller.signal, this.deps.limits().attemptMs, () => {
        abortWith(controller, ABORT_ATTEMPT)
      })
      if (controller.signal.aborted) throw errorForAbort(controller.signal)
      if (this.removed.has(next.id)) return false
      const keepText = claimed.kind === 'note' && claimed.mimeType.startsWith('text/')
      const settled = keptFields(claimed, {
        status: result.duplicate ? 'duplicate' : 'done',
        progress: 1,
        progressKnown: true,
        driveFileId: result.driveFileId || null,
        error: null,
        keepBlob: keepText,
        needsDriveAuth: false,
      })
      closed = true
      await writeChain
      await this.deps.putUpload(settled)
      this.deps.onUpdate(settled)
      if (!keepText) {
        try {
          await this.deps.deleteBlob(claimed.id)
        } catch {
          // The row is already confirmed. A leftover blob must not stick the queue.
        }
      }
      return false
    } catch (error) {
      if (this.removed.has(next.id)) return false
      const reason = controller.signal.aborted ? errorForAbort(controller.signal) : error
      const decision = classifyUploadError(reason, claimed.attempts + 1, this.deps.now())
      const updated = keptFields(claimed, {
        status: decision.status,
        attempts: decision.attempts,
        retryAfter: decision.retryAfter,
        error: decision.error,
        progress: 0,
        progressKnown: false,
        needsDriveAuth: decision.authExpired,
      })
      closed = true
      await writeChain
      await this.deps.putUpload(updated)
      this.deps.onUpdate(updated)
      if (decision.authExpired) {
        this.authHold = true
        const renewed = await this.deps.onAuthExpired()
        if (renewed) {
          this.authHold = false
          const cleared = keptFields(updated, { needsDriveAuth: false, error: null })
          await this.deps.putUpload(cleared)
          this.deps.onUpdate(cleared)
          this.pumpAgain = true
        }
        return true
      }
      if (decision.retryAfter != null) {
        this.deps.scheduleRetry(Math.max(500, decision.retryAfter - this.deps.now()))
      }
      return false
    } finally {
      this.live.delete(next.id)
      this.removed.delete(next.id)
    }
  }

  async retry(id: string): Promise<void> {
    if (this.retryLocks.has(id) || this.live.has(id)) return
    this.retryLocks.add(id)
    try {
      const item = (await this.deps.listUploads()).find((row) => row.id === id)
      if (!item) return
      if (item.status === 'done' || item.status === 'duplicate' || item.status === 'draft' || item.status === 'uploading') {
        return
      }
      const queued = keptFields(item, {
        status: 'queued',
        error: null,
        attempts: 0,
        retryAfter: null,
        progress: 0,
        progressKnown: false,
        needsDriveAuth: false,
      })
      await this.deps.putUpload(queued)
      this.deps.onUpdate(queued)
      this.releaseAuthHold()
      await this.pump()
    } finally {
      this.retryLocks.delete(id)
    }
  }

  async retryAll(): Promise<void> {
    if (this.retryAllLock) return
    this.retryAllLock = true
    try {
      const liveIds = new Set(this.live.keys())
      const rows = await this.deps.listUploads()
      for (const item of rows) {
        if (!isRetryAllEligible(item, liveIds)) continue
        const queued = keptFields(item, {
          status: 'queued',
          error: null,
          attempts: 0,
          retryAfter: null,
          progress: 0,
          progressKnown: false,
          needsDriveAuth: false,
        })
        await this.deps.putUpload(queued)
        this.deps.onUpdate(queued)
      }
      this.releaseAuthHold()
      await this.pump()
    } finally {
      this.retryAllLock = false
    }
  }

  async cancel(id: string): Promise<void> {
    const controller = this.live.get(id)
    if (controller) {
      abortWith(controller, ABORT_CANCEL)
      return
    }
    const item = (await this.deps.listUploads()).find((row) => row.id === id)
    if (!item) return
    if (item.status === 'done' || item.status === 'duplicate' || item.status === 'draft') return
    const cancelled = keptFields(item, {
      status: 'cancelled',
      progress: 0,
      progressKnown: false,
      error: 'Cancelled. The photo stays on this phone.',
      retryAfter: null,
      needsDriveAuth: false,
    })
    await this.deps.putUpload(cancelled)
    this.deps.onUpdate(cancelled)
  }

  /**
   * Delete the phone's copy only. This never calls Drive, including trash.
   * A row that is not already in Drive asks first.
   */
  async remove(id: string): Promise<void> {
    const item = (await this.deps.listUploads()).find((row) => row.id === id)
    if (!item) return
    const delivered = item.status === 'done' || item.status === 'duplicate'
    if (!delivered && !this.deps.confirmRemove(item)) return
    this.removed.add(id)
    const controller = this.live.get(id)
    if (controller) abortWith(controller, ABORT_CANCEL)
    await this.deps.deleteUpload(id)
    this.deps.onRemoved(id)
  }
}
