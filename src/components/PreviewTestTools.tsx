import { useState } from 'react'
import {
  FAULT_INJECTION_MARKER,
  NEXT_SEND_FAULTS,
  armNextSendFault,
  faultLabel,
  readArmedFault,
  seedOldStuckPhoto,
  type NextSendFault,
} from '../lib/faultInjection'
import { SHORTENED_UPLOAD_LIMITS, setShortenedUploadLimits, shortenedUploadLimits } from '../lib/uploadTransport'

/**
 * Collapsed tools on the Uploads screen. Mounted only when
 * `import.meta.env.VITE_APP_ENV === 'preview'`, so this file is not in the production bundle.
 */
export function PreviewTestTools() {
  const [fault, setFault] = useState<NextSendFault>(readArmedFault())
  const [shortLimits, setShortLimits] = useState(shortenedUploadLimits())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  return (
    <details className="mt-4 rounded-2xl bg-[var(--nc-card)] px-3 py-2" data-testid="preview-test-tools" data-marker={FAULT_INJECTION_MARKER}>
      <summary className="cursor-pointer py-2 text-[14px] font-semibold">Test tools</summary>
      <p className="mt-2 text-[13px] leading-snug text-[var(--nc-muted)]">
        These tools are only on the preview site. They write a test photo on this phone, or change the next send. They do not delete anything in Drive.
      </p>
      <button
        type="button"
        disabled={busy}
        className="pressable mt-3 min-h-11 w-full rounded-xl bg-[var(--nc-card-2)] text-[14px] font-semibold"
        onClick={() => {
          setBusy(true)
          void seedOldStuckPhoto()
            .then(() => {
              const url = new URL(window.location.href)
              url.searchParams.set('previewTab', 'uploads')
              window.location.assign(url.toString())
            })
            .catch((error: unknown) => {
              setBusy(false)
              setNote(error instanceof Error ? error.message : 'Could not save the test photo.')
            })
        }}
      >
        Seed old stuck photo
      </button>
      <label className="mt-3 block text-[13px] font-medium" htmlFor="preview-next-send">
        Next send
      </label>
      <select
        id="preview-next-send"
        className="mt-1 min-h-11 w-full rounded-xl bg-[var(--nc-card-2)] px-3 text-[14px]"
        value={fault}
        onChange={(event) => {
          const next = event.target.value as NextSendFault
          setFault(next)
          armNextSendFault(next)
        }}
      >
        {NEXT_SEND_FAULTS.map((item) => (
          <option key={item} value={item}>
            {faultLabel(item)}
          </option>
        ))}
      </select>
      <p className="mt-2 text-[12px] leading-snug text-[var(--nc-muted)]">
        Never answer and stall stop making progress, then the queue retries. The drop mode lets Drive store the file, then tells the app the connection failed. The next try should find that file and not upload it again. Set this back to Normal when you are done.
      </p>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-[14px]">
        <input
          type="checkbox"
          checked={shortLimits}
          onChange={(event) => {
            const on = event.target.checked
            setShortLimits(on)
            setShortenedUploadLimits(on)
          }}
        />
        Shortened limits
      </label>
      <p className="mt-1 text-[12px] leading-snug text-[var(--nc-muted)]">
        When this is checked, a stall waits {SHORTENED_UPLOAD_LIMITS.stallMs / 1000}s, a whole attempt waits{' '}
        {SHORTENED_UPLOAD_LIMITS.attemptMs / 1000}s, and one Drive request waits {SHORTENED_UPLOAD_LIMITS.requestMs / 1000}s.
        The live app stays at 45 seconds, 5 minutes, and 45 seconds.
      </p>
      {note ? <p className="mt-2 text-[13px] leading-snug">{note}</p> : null}
    </details>
  )
}
