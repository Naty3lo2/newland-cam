import { brand } from '../config/brand'
import { SHORTENED_UPLOAD_LIMITS, shortenedUploadLimits } from './uploadTransport'

/**
 * How long one upload attempt may sit still.
 * The numbers a company can change live on `brand.upload`.
 * These defaults apply when a field is missing or not a positive number.
 */
export const DEFAULT_STALL_MS = 45_000
export const DEFAULT_ATTEMPT_MS = 5 * 60_000
export const DEFAULT_REQUEST_MS = 45_000

export type UploadLimits = {
  /** Abort an XHR when `xhr.upload.onprogress` reports no new bytes for this long. */
  stallMs: number
  /** Cap for one whole attempt, including folder lookup. This is the watchdog. */
  attemptMs: number
  /** Cap for one Drive `fetch` in `DriveClient.request`. */
  requestMs: number
}

export const DEFAULT_UPLOAD_LIMITS: UploadLimits = {
  stallMs: DEFAULT_STALL_MS,
  attemptMs: DEFAULT_ATTEMPT_MS,
  requestMs: DEFAULT_REQUEST_MS,
}

function positive(value: number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  return fallback
}

/**
 * An explicit override wins. In a preview build, the Test tools checkbox
 * selects the short timers when a field is not overridden. Production always
 * uses the brand defaults: 45 seconds, 5 minutes, and 45 seconds.
 */
export function resolveUploadLimits(override?: Partial<UploadLimits> | null): UploadLimits {
  const configured = brand.upload
  const base: UploadLimits = shortenedUploadLimits()
    ? { ...SHORTENED_UPLOAD_LIMITS }
    : {
        stallMs: positive(configured?.stallMs, DEFAULT_STALL_MS),
        attemptMs: positive(configured?.attemptMs, DEFAULT_ATTEMPT_MS),
        requestMs: positive(configured?.requestMs, DEFAULT_REQUEST_MS),
      }
  return {
    stallMs: positive(override?.stallMs, base.stallMs),
    attemptMs: positive(override?.attemptMs, base.attemptMs),
    requestMs: positive(override?.requestMs, base.requestMs),
  }
}
