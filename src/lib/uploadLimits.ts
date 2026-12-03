import { brand } from '../config/brand'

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

/** Brand values win. A caller can override a single attempt, which tests do. */
export function resolveUploadLimits(override?: Partial<UploadLimits> | null): UploadLimits {
  const configured = brand.upload
  return {
    stallMs: positive(override?.stallMs, positive(configured?.stallMs, DEFAULT_STALL_MS)),
    attemptMs: positive(override?.attemptMs, positive(configured?.attemptMs, DEFAULT_ATTEMPT_MS)),
    requestMs: positive(override?.requestMs, positive(configured?.requestMs, DEFAULT_REQUEST_MS)),
  }
}
