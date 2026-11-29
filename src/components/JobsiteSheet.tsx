import { Check, MapPin, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { brand } from '../config/brand'
import { formatDistance } from '../lib/geo'
import { activeJobs } from '../lib/jobVisibility'
import { useApp } from '../state/useApp'
import { Sheet } from './Sheet'

export function JobsiteSheet() {
  const { jobsites, activeJobsite, nearby, selectJobsite, openAddJobsite, closeOverlay, assignIds } = useApp()
  const [query, setQuery] = useState('')
  const assigning = assignIds.length > 0
  const listed = activeJobs(jobsites, brand.features.archiveHide)
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const rows = [...listed].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
    if (!needle) return rows
    return rows.filter((jobsite) => `${jobsite.name} ${jobsite.address}`.toLowerCase().includes(needle))
  }, [listed, query])

  return (
    <Sheet title={assigning ? 'Choose a jobsite' : 'Jobsites'} onBack={closeOverlay}>
      {assigning && (
        <p className="mb-3 text-[14px] leading-snug text-[var(--nc-muted)]">
          This sets the project for {assignIds.length} photo{assignIds.length === 1 ? '' : 's'}. Where you are standing is not used.
        </p>
      )}
      {nearby && !assigning && (
        <button
          type="button"
          onClick={() => selectJobsite(nearby.id)}
          className="pressable mb-3 min-h-14 w-full rounded-2xl bg-[var(--nc-card)] px-4 py-3 text-left"
        >
          <div className="text-[12px] font-medium text-[var(--nc-sage)]">Nearby</div>
          <div className="mt-0.5 text-[16px] font-semibold">
            {nearby.name} · {formatDistance(nearby.distanceMeters)}
          </div>
        </button>
      )}
      {listed.length > 8 && (
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter projects"
          className="mb-3 w-full rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none placeholder:text-[var(--nc-muted)] focus:border-[var(--nc-gold)]"
        />
      )}
      {filtered.length === 0 ? (
        brand.features.archiveHide && listed.length === 0 && jobsites.length > 0 ? (
          <div className="rounded-2xl bg-[var(--nc-card)] px-4 py-6 text-center">
            <p className="text-[16px] font-medium">No active jobs</p>
            <p className="mt-1 text-[14px] leading-snug text-[var(--nc-muted)]">
              Restore or unhide a job from the Jobs tab.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[var(--nc-card)] px-4 py-6 text-center">
            <p className="text-[16px] font-medium">No jobsites yet</p>
            <p className="mt-1 text-[14px] leading-snug text-[var(--nc-muted)]">
              Add the project Ryan is walking onto. Pin it so the next visit can be suggested.
            </p>
          </div>
        )
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((jobsite) => {
            const active = jobsite.id === activeJobsite?.id
            return (
              <li key={jobsite.id}>
                <button
                  type="button"
                  onClick={() => selectJobsite(jobsite.id)}
                  className="pressable flex min-h-[68px] w-full items-center gap-3 rounded-2xl bg-[var(--nc-card)] px-4 py-3 text-left"
                >
                  <MapPin className={active ? 'text-[var(--nc-gold)]' : 'text-[var(--nc-muted)]'} size={20} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-semibold">{jobsite.name}</span>
                    <span className="mt-0.5 block truncate text-[13px] text-[var(--nc-muted)]">
                      {jobsite.address || (jobsite.latitude != null ? 'Pinned' : 'Not pinned yet')}
                    </span>
                  </span>
                  {active && !assigning && <Check className="text-[var(--nc-gold)]" size={20} aria-label="Selected" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <button
        type="button"
        data-testid="add-jobsite"
        onClick={openAddJobsite}
        className="pressable mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)]"
      >
        <Plus size={20} aria-hidden />
        Add a jobsite
      </button>
    </Sheet>
  )
}
