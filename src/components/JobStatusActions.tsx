import { useRef, useState } from 'react'
import type { JobStatus } from '../lib/jobFolderMeta'

type StatusAction = 'archive' | 'hide' | 'restore' | 'unhide'

const ACTIONS: Record<StatusAction, { idle: string; working: string; next: JobStatus; testId: string }> = {
  archive: { idle: 'Archive jobsite', working: 'Archiving…', next: 'archived', testId: 'archive-jobsite' },
  hide: { idle: 'Hide from app', working: 'Hiding…', next: 'hidden', testId: 'hide-jobsite' },
  restore: { idle: 'Restore', working: 'Restoring…', next: 'active', testId: 'restore-jobsite' },
  unhide: { idle: 'Unhide', working: 'Unhiding…', next: 'active', testId: 'unhide-jobsite' },
}

function actionsFor(status: JobStatus): StatusAction[] {
  if (status === 'archived') return ['restore']
  if (status === 'hidden') return ['unhide']
  return ['archive', 'hide']
}

/**
 * Each button is its own tap target. While a save runs, every button ignores
 * another tap, and only the tapped button changes its label. The others stay
 * at full strength.
 */
export function JobStatusActions({
  status,
  onChange,
}: {
  status: JobStatus
  onChange: (next: JobStatus) => Promise<void> | void
}) {
  const [pending, setPending] = useState<StatusAction | null>(null)
  const pendingRef = useRef<StatusAction | null>(null)
  const choices = actionsFor(status)
  const shown = pending !== null && choices.includes(pending) ? pending : null

  async function run(action: StatusAction) {
    if (pendingRef.current) return
    pendingRef.current = action
    setPending(action)
    try {
      await onChange(ACTIONS[action].next)
    } catch {
      // setJobStatus shows offline, upload, and Drive messages itself.
    } finally {
      pendingRef.current = null
      setPending(null)
    }
  }

  return (
    <div className="mt-6">
      <p className="text-[13px] leading-snug text-[var(--nc-muted)]">
        Archive and hide leave the Drive folder where it is. They do not move or delete files.
      </p>
      <div data-testid="job-status-actions" className="mt-3 flex flex-col gap-2">
        {choices.map((action) => {
          const copy = ACTIONS[action]
          const working = shown === action
          const locked = shown !== null
          return (
            <button
              key={action}
              type="button"
              data-testid={copy.testId}
              data-state={working ? 'working' : locked ? 'unavailable' : 'ready'}
              aria-busy={working ? true : undefined}
              disabled={locked}
              onClick={() => void run(action)}
              className={
                locked
                  ? 'job-status-action relative block min-h-12 w-full touch-manipulation rounded-xl border border-[var(--nc-line)] bg-transparent text-[15px] font-medium text-[var(--nc-text)]'
                  : 'pressable job-status-action relative block min-h-12 w-full touch-manipulation rounded-xl border border-[var(--nc-line)] bg-transparent text-[15px] font-medium'
              }
            >
              {working ? copy.working : copy.idle}
            </button>
          )
        })}
      </div>
    </div>
  )
}
