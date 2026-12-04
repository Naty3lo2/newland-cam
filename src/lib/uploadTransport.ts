/**
 * One seam on the photo/note send path.
 *
 * Preview builds register a listener. Production ignores it because
 * `import.meta.env.VITE_APP_ENV === 'preview'` is false and the branch is dead.
 * Do not import `faultInjection.ts` from here. That file carries the marker
 * that the production bundle scan looks for.
 *
 * PR #10 (`uploadTransfer.ts` and `uploadLimits.ts`) should call this module
 * after a rebase. The steps are in
 * docs/decisions/2026-12-02-preview-environment.md.
 */

export type UploadTransportEvent =
  | { phase: 'before-send'; total: number }
  | { phase: 'progress'; loaded: number; total: number }
  | { phase: 'confirmed'; fileId: string }

export type UploadTransportDecision =
  | { action: 'continue' }
  | { action: 'hang' }
  | { action: 'stall' }
  | { action: 'drop-after-success' }
  | { action: 'unauthorized' }
  | { action: 'offline' }

export type UploadTransportHook = (event: UploadTransportEvent) => UploadTransportDecision | void

/**
 * Timers the preview "Shortened limits" toggle asks the reliability layer to use.
 * This build does not time out a send. `resolveUploadLimits` should read
 * `shortenedUploadLimits()` and return these numbers when it is true.
 */
export const SHORTENED_UPLOAD_LIMITS = {
  stallMs: 2_000,
  attemptMs: 6_000,
  requestMs: 2_000,
} as const

const SHORT_LIMITS_KEY = 'cub3d-preview-short-upload-limits'

let hook: UploadTransportHook | null = null
let shortened = false

export function registerUploadTransport(next: UploadTransportHook | null): void {
  hook = next
}

export function consultUploadTransport(event: UploadTransportEvent): UploadTransportDecision {
  if (import.meta.env.VITE_APP_ENV !== 'preview') return { action: 'continue' }
  return hook?.(event) ?? { action: 'continue' }
}

export function setShortenedUploadLimits(on: boolean): void {
  if (import.meta.env.VITE_APP_ENV !== 'preview') return
  shortened = on
  try {
    if (on) sessionStorage.setItem(SHORT_LIMITS_KEY, '1')
    else sessionStorage.removeItem(SHORT_LIMITS_KEY)
  } catch {
    // Private mode can refuse storage. The in-memory flag still applies.
  }
}

export function shortenedUploadLimits(): boolean {
  if (import.meta.env.VITE_APP_ENV !== 'preview') return false
  if (shortened) return true
  try {
    shortened = sessionStorage.getItem(SHORT_LIMITS_KEY) === '1'
  } catch {
    shortened = false
  }
  return shortened
}
