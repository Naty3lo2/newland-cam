import { MapPin, Plus } from 'lucide-react'
import { brand } from '../config/brand'
import { formatWhen } from '../lib/format'
import type { JobStatus } from '../lib/jobFolderMeta'
import { partitionJobs } from '../lib/jobVisibility'
import type { Jobsite } from '../types'
import { useApp } from '../state/useApp'

export function JobsScreen() {
  const {
    jobsites,
    activeJobsite,
    selectJobsite,
    openEditJobsite,
    openAddJobsite,
    setTab,
    auth,
    signIn,
    signOut,
    syncDrive,
    syncing,
    driveWarning,
    driveInfo,
    openJobsiteDrive,
    openJobFolder,
    setJobStatus,
  } = useApp()
  const grouped = partitionJobs(jobsites, brand.features.archiveHide)
  const rows = [...grouped.active].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
  const archived = [...grouped.archived].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
  const hidden = [...grouped.hidden].sort((a, b) => b.lastUsedAt - a.lastUsedAt)

  return (
    <div className="flex flex-col pt-8 pb-6">
      <p className="text-[11px] font-medium tracking-[0.18em] text-[var(--nc-sage)]">{brand.companyName.toUpperCase()}</p>
      <h1 className="mt-1 text-[32px] font-semibold tracking-tight">Jobs</h1>
      <p className="mt-1 text-[14px] text-[var(--nc-muted)]">Projects saved on this phone</p>

      {driveWarning && <p className="mt-4 rounded-2xl bg-[var(--nc-card)] px-3.5 py-3 text-[13px] leading-snug text-[var(--nc-warn)]">{driveWarning}</p>}
      {driveInfo && <p className="mt-3 text-[13px] leading-snug text-[var(--nc-muted)]">{driveInfo}</p>}

      {rows.length === 0 ? (
        jobsites.length === 0 ? (
          <div className="mt-6 rounded-[22px] bg-[var(--nc-card)] px-4 py-8 text-center">
            <MapPin className="mx-auto text-[var(--nc-gold)]" size={28} aria-hidden />
            <p className="mt-3 text-[16px] font-medium">No jobsites yet</p>
            <p className="mt-1 text-[14px] leading-snug text-[var(--nc-muted)]">
              Add the first project. Pin it while you’re standing there, and Newland Cam can suggest it next time.
            </p>
          </div>
        ) : (
          <div className="mt-6 rounded-[22px] bg-[var(--nc-card)] px-4 py-8 text-center">
            <p className="text-[16px] font-medium">No active jobs</p>
            <p className="mt-1 text-[14px] leading-snug text-[var(--nc-muted)]">Archived and hidden jobs are in the sections below.</p>
          </div>
        )
      ) : (
        <ul className="mt-5 flex flex-col gap-2">
          {rows.map((jobsite) => {
            const active = jobsite.id === activeJobsite?.id
            return (
              <li key={jobsite.id} className="rounded-2xl bg-[var(--nc-card)]">
                <button
                  type="button"
                  onClick={() => {
                    selectJobsite(jobsite.id)
                    setTab('camera')
                  }}
                  className="pressable w-full px-4 py-3 text-left"
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[16px] font-semibold">{jobsite.name}</span>
                    {active && <span className="text-[12px] font-medium text-[var(--nc-gold)]">Current</span>}
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] text-[var(--nc-muted)]">
                    {jobsite.address || (jobsite.latitude != null ? 'Pinned' : 'Not pinned yet')} · {formatWhen(jobsite.lastUsedAt)}
                  </span>
                </button>
                <div className="flex gap-4 px-4 pb-3">
                  <button type="button" onClick={() => openEditJobsite(jobsite.id)} className="text-[13px] font-medium text-[var(--nc-gold)]">
                    Edit
                  </button>
                  <button
                    type="button"
                    data-testid="open-drive"
                    onClick={() => void openJobsiteDrive(jobsite.id)}
                    className="text-[13px] font-medium text-[var(--nc-gold)]"
                  >
                    Open in Drive
                  </button>
                  <button
                    type="button"
                    data-testid="job-folder"
                    onClick={() => openJobFolder(jobsite.id)}
                    className="text-[13px] font-medium text-[var(--nc-gold)]"
                  >
                    Notes & files
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {brand.features.archiveHide && (
        <>
          <JobStatusSection
            testId="archived-jobs"
            title="Archived jobs"
            jobs={archived}
            actionLabel="Restore"
            onAction={setJobStatus}
          />
          <JobStatusSection testId="hidden-jobs" title="Hidden jobs" jobs={hidden} actionLabel="Unhide" onAction={setJobStatus} />
        </>
      )}

      <button
        type="button"
        onClick={openAddJobsite}
        className="pressable mt-4 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)]"
      >
        <Plus size={18} aria-hidden />
        Add a jobsite
      </button>

      <section className="mt-8 rounded-[20px] border border-[var(--nc-line)] px-4 py-4">
        <h2 className="text-[13px] font-medium tracking-wide text-[var(--nc-muted)]">GOOGLE DRIVE</h2>
        {auth.status === 'signed_in' ? (
          <>
            <p className="mt-2 text-[15px]">{auth.email}</p>
            <div className="mt-3 flex gap-4">
              <button type="button" onClick={() => void syncDrive()} className="text-[14px] font-medium text-[var(--nc-gold)]" disabled={syncing}>
                {syncing ? 'Syncing…' : 'Sync from Drive'}
              </button>
              <button type="button" onClick={signOut} className="text-[14px] font-medium text-[var(--nc-muted)]">
                Sign out
              </button>
            </div>
          </>
        ) : auth.status === 'unconfigured' || auth.status === 'needs_allowlist' ? (
          <p className="mt-2 text-[14px] leading-snug text-[var(--nc-muted)]">
            Google Drive is not set up on this copy of the app yet. Photos you queue stay on this phone.
          </p>
        ) : (
          <>
            <p className="mt-2 text-[14px] leading-snug text-[var(--nc-muted)]">
              Connect the Google account that owns the company Drive.
            </p>
            <button
              type="button"
              onClick={() => void signIn(auth.status === 'missing_scope' ? 'consent' : 'select_account')}
              className="pressable mt-3 min-h-11 rounded-xl bg-[var(--nc-gold)] px-4 text-[15px] font-semibold text-[var(--nc-gold-ink)]"
            >
              Connect Google Drive
            </button>
          </>
        )}
      </section>
    </div>
  )
}

function JobStatusSection({
  testId,
  title,
  jobs,
  actionLabel,
  onAction,
}: {
  testId: string
  title: string
  jobs: Jobsite[]
  actionLabel: string
  onAction: (id: string, status: JobStatus) => Promise<void>
}) {
  return (
    <details className="mt-4 rounded-[20px] border border-[var(--nc-line)] px-4 py-1" data-testid={testId}>
      <summary className="min-h-11 cursor-pointer py-2 text-[15px] font-medium">
        {title} ({jobs.length})
      </summary>
      {jobs.length === 0 ? (
        <p className="pb-3 text-[13px] leading-snug text-[var(--nc-muted)]">None right now.</p>
      ) : (
        <ul className="flex flex-col gap-2 pb-3">
          {jobs.map((jobsite) => (
            <li key={jobsite.id} className="flex min-h-12 items-center gap-3 rounded-2xl bg-[var(--nc-card)] px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{jobsite.name}</span>
              <button
                type="button"
                onClick={() => void onAction(jobsite.id, 'active')}
                className="pressable min-h-11 shrink-0 rounded-xl px-3 text-[14px] font-semibold text-[var(--nc-gold)]"
              >
                {actionLabel}
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}
