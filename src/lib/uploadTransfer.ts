import { CancelledError, NetworkError, StalledError } from './queuePolicy'
import type { UploadLimits } from './uploadLimits'

export const ABORT_STALL = 'stall'
export const ABORT_ATTEMPT = 'attempt'
export const ABORT_CANCEL = 'cancel'

export function abortWith(controller: AbortController, reason: string): void {
  if (!controller.signal.aborted) controller.abort(reason)
}

export function abortReason(signal: AbortSignal | null | undefined): string | null {
  if (!signal?.aborted) return null
  return typeof signal.reason === 'string' ? signal.reason : null
}

export function errorForAbort(signal: AbortSignal): Error {
  if (abortReason(signal) === ABORT_CANCEL) return new CancelledError()
  if (abortReason(signal) === ABORT_ATTEMPT) {
    return new StalledError('This upload attempt took too long. The photo stays on this phone.')
  }
  return new StalledError('The upload stalled. The photo stays on this phone.')
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw errorForAbort(signal)
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

/**
 * One Drive `fetch`. The timer always settles the promise, even when `fetch`
 * ignores the abort signal. A cancel signal wins over the timeout.
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  onStall: () => StalledError,
): Promise<Response> {
  const timeout = new AbortController()
  const cancel = init.signal
  let timer: ReturnType<typeof setTimeout> | undefined
  const clear = () => {
    if (timer) clearTimeout(timer)
  }
  try {
    return await new Promise<Response>((resolve, reject) => {
      const fail = (error: Error) => {
        clear()
        reject(error)
      }
      timer = setTimeout(() => {
        abortWith(timeout, ABORT_STALL)
        fail(onStall())
      }, timeoutMs)
      if (cancel?.aborted) {
        fail(errorForAbort(cancel))
        return
      }
      const onCancel = () => {
        abortWith(timeout, abortReason(cancel) ?? ABORT_CANCEL)
        fail(errorForAbort(cancel!))
      }
      cancel?.addEventListener('abort', onCancel, { once: true })
      fetch(input, { ...init, signal: timeout.signal }).then(
        (response) => {
          clear()
          cancel?.removeEventListener('abort', onCancel)
          resolve(response)
        },
        (error: unknown) => {
          cancel?.removeEventListener('abort', onCancel)
          if (cancel?.aborted) {
            fail(errorForAbort(cancel))
            return
          }
          if (timeout.signal.aborted || isAbortError(error)) {
            fail(onStall())
            return
          }
          fail(new NetworkError())
        },
      )
    })
  } finally {
    clear()
  }
}

export type XhrBody = Blob | Document | XMLHttpRequestBodyInit | null

/**
 * PUT or POST the file. A stall timer resets only when `loaded` increases.
 * An overall timer caps the request. Both call `xhr.abort()`.
 */
export function sendBlobXhr(input: {
  method: 'PUT' | 'POST'
  url: string
  body: Blob
  headers: Record<string, string>
  limits: UploadLimits
  signal?: AbortSignal
  onProgress: (value: number) => void
}): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    let settled = false
    let lastLoaded = 0
    let stallTimer: ReturnType<typeof setTimeout> | undefined
    let attemptTimer: ReturnType<typeof setTimeout> | undefined

    const stopTimers = () => {
      if (stallTimer) clearTimeout(stallTimer)
      if (attemptTimer) clearTimeout(attemptTimer)
      stallTimer = undefined
      attemptTimer = undefined
    }
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      stopTimers()
      if (input.signal) input.signal.removeEventListener('abort', onAbort)
      fn()
    }
    const fail = (error: Error) => finish(() => reject(error))
    const abortXhr = () => {
      try {
        xhr.abort()
      } catch {
        // The request may already be finished.
      }
    }
    const armStall = () => {
      if (stallTimer) clearTimeout(stallTimer)
      stallTimer = setTimeout(() => {
        abortXhr()
        fail(new StalledError('The upload stalled. No new data was sent. The photo stays on this phone.'))
      }, input.limits.stallMs)
    }
    const onAbort = () => {
      abortXhr()
      if (input.signal) fail(errorForAbort(input.signal))
    }

    if (input.signal?.aborted) {
      fail(errorForAbort(input.signal))
      return
    }
    input.signal?.addEventListener('abort', onAbort)
    armStall()
    attemptTimer = setTimeout(() => {
      abortXhr()
      fail(new StalledError('This upload attempt took too long. The photo stays on this phone.'))
    }, input.limits.attemptMs)

    xhr.open(input.method, input.url)
    for (const [key, value] of Object.entries(input.headers)) xhr.setRequestHeader(key, value)
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return
      if (event.loaded <= lastLoaded) return
      lastLoaded = event.loaded
      armStall()
      if (event.loaded > 0) input.onProgress(event.loaded / event.total)
    }
    xhr.onload = () => finish(() => resolve({ status: xhr.status, responseText: xhr.responseText ?? '' }))
    xhr.onerror = () => fail(new NetworkError())
    xhr.onabort = () => {
      if (input.signal?.aborted) fail(errorForAbort(input.signal))
      else fail(new StalledError('The upload stalled. No new data was sent. The photo stays on this phone.'))
    }
    xhr.send(input.body)
  })
}

/**
 * Reject when `work` rejects, when `signal` aborts, or when `attemptMs` passes.
 * The late path is attached so a timeout cannot leave an unhandled rejection.
 * `onGiveUp` runs only for the overall cap, so the caller can abort the live request.
 */
export function withAttempt<T>(
  work: Promise<T>,
  signal: AbortSignal,
  attemptMs: number,
  onGiveUp: () => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      fn()
    }
    const timer = setTimeout(() => {
      onGiveUp()
      settle(() => reject(new StalledError('This upload attempt took too long. The photo stays on this phone.')))
    }, attemptMs)
    const onAbort = () => settle(() => reject(errorForAbort(signal)))
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort)
    work.then(
      (value) => settle(() => (signal.aborted ? reject(errorForAbort(signal)) : resolve(value))),
      (error: unknown) => settle(() => reject(signal.aborted ? errorForAbort(signal) : error)),
    )
  })
}
