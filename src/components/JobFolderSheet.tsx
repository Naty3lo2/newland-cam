import { useEffect, useState } from 'react'
import type { DriveListedFile } from '../lib/drive'
import { formatWhen } from '../lib/format'
import { useApp } from '../state/useApp'
import { Sheet } from './Sheet'

export function JobFolderSheet() {
  const {
    jobsites,
    jobFolderId,
    savedNotes,
    closeOverlay,
    copyNoteText,
    shareNoteText,
    listJobDriveFiles,
    trashJobDriveFiles,
  } = useApp()
  const jobsite = jobsites.find((item) => item.id === jobFolderId) ?? null
  const notes = savedNotes.filter((note) => note.jobsiteId === jobsite?.id)
  const [files, setFiles] = useState<DriveListedFile[]>([])
  const [fileMessage, setFileMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [confirming, setConfirming] = useState(false)
  const [trashing, setTrashing] = useState(false)

  useEffect(() => {
    if (!jobsite) return
    let cancel = false
    setLoading(true)
    setFileMessage('')
    void listJobDriveFiles(jobsite.id).then((result) => {
      if (cancel) return
      setLoading(false)
      if (result.ok) {
        setFiles(result.files)
        setSelected([])
      } else {
        setFiles([])
        setFileMessage(result.message)
      }
    })
    return () => {
      cancel = true
    }
  }, [jobsite, listJobDriveFiles])

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  async function trashSelected() {
    const ids = selected
    setTrashing(true)
    const result = await trashJobDriveFiles(ids)
    setTrashing(false)
    setConfirming(false)
    if (jobsite) {
      const refreshed = await listJobDriveFiles(jobsite.id)
      if (refreshed.ok) {
        setFiles(refreshed.files)
        setSelected([])
      } else if (result.trashed > 0) {
        setFiles((current) => current.filter((file) => !ids.includes(file.id)))
        setSelected([])
      }
    }
    if (result.failed.length > 0) {
      const why = [...new Set(result.failed)].join(' ')
      setFileMessage(result.trashed > 0 ? `Moved ${result.trashed} to Drive trash. ${why}` : why)
      return
    }
    if (result.trashed > 0) {
      setFileMessage(`Moved ${result.trashed} file${result.trashed === 1 ? '' : 's'} to Drive trash.`)
    }
  }

  const owned = files.filter((file) => file.createdByApp)
  const allSelected = owned.length > 0 && owned.every((file) => selected.includes(file.id))

  return (
    <Sheet title={jobsite?.name ?? 'Job'} onBack={closeOverlay}>
      <h3 className="text-[13px] font-medium tracking-wide text-[var(--nc-muted)]">NOTES ON THIS PHONE</h3>
      {notes.length === 0 ? (
        <p className="mt-2 text-[14px] leading-snug text-[var(--nc-muted)]">
          Saved notes for this job stay here after you clear Uploads. The 50 newest are kept.
        </p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {notes.map((note) => (
            <li key={note.id} className="rounded-2xl bg-[var(--nc-card)] px-3.5 py-3" data-testid="saved-note">
              <p className="truncate text-[14px] font-semibold">{note.filename}</p>
              <p className="mt-0.5 text-[12px] text-[var(--nc-muted)]">
                {note.noteTypeLabel ? `${note.noteTypeLabel} · ` : ''}
                {formatWhen(note.createdAt)}
              </p>
              <p className="mt-2 line-clamp-3 text-[14px] leading-snug">{note.text}</p>
              <div className="mt-2 flex gap-4">
                <button
                  type="button"
                  data-testid="copy-saved-note"
                  onClick={() => void copyNoteText(note.text)}
                  className="text-[13px] font-semibold text-[var(--nc-gold)]"
                >
                  Copy
                </button>
                <button
                  type="button"
                  data-testid="share-saved-note"
                  onClick={() => void shareNoteText(note.filename, note.text)}
                  className="text-[13px] font-semibold text-[var(--nc-gold)]"
                >
                  Share
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-6 text-[13px] font-medium tracking-wide text-[var(--nc-muted)]">FILES IN DRIVE</h3>
      {loading && <p className="mt-2 text-[14px] text-[var(--nc-muted)]">Loading files…</p>}
      {fileMessage && (
        <p className="mt-2 text-[14px] leading-snug text-[var(--nc-muted)]" data-testid="drive-file-message">
          {fileMessage}
        </p>
      )}
      {!loading && files.length === 0 && !fileMessage && (
        <p className="mt-2 text-[14px] text-[var(--nc-muted)]">No files in this job’s Drive folder.</p>
      )}
      {files.length > 0 && (
        <>
          {owned.length > 0 && (
            <label className="mt-2 flex min-h-11 items-center gap-2 text-[14px]">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? [] : owned.map((file) => file.id))}
              />
              Select all Newland Cam files
            </label>
          )}
          <ul className="mt-1 flex flex-col gap-1">
            {files.map((file) => (
              <li key={file.id}>
                {file.createdByApp ? (
                  <label className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--nc-card)] px-3 py-2 text-[14px]">
                    <input
                      type="checkbox"
                      checked={selected.includes(file.id)}
                      onChange={() => toggle(file.id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{file.name}</span>
                      {file.folderName && (
                        <span className="block truncate text-[12px] text-[var(--nc-muted)]">{file.folderName}</span>
                      )}
                    </span>
                  </label>
                ) : (
                  <div className="rounded-xl bg-[var(--nc-card)] px-3 py-2 text-[14px]" data-testid="foreign-drive-file">
                    <span className="block truncate">{file.name}</span>
                    {file.folderName && (
                      <span className="block truncate text-[12px] text-[var(--nc-muted)]">{file.folderName}</span>
                    )}
                    <span className="mt-1 block text-[12px] leading-snug text-[var(--nc-muted)]">
                      Not created by Newland Cam - manage in Google Drive
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {confirming ? (
            <div className="mt-3 rounded-2xl border border-[var(--nc-danger)] px-3.5 py-3" data-testid="trash-confirm">
              <p className="text-[14px] leading-snug">
                Move {selected.length} file{selected.length === 1 ? '' : 's'} to Drive trash? You can restore them from Google Drive’s trash.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={trashing}
                  onClick={() => void trashSelected()}
                  className="pressable min-h-11 flex-1 rounded-xl bg-[var(--nc-danger)] text-[15px] font-semibold text-[var(--nc-gold-ink)] disabled:opacity-50"
                >
                  {trashing ? 'Moving…' : 'Move to trash'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="pressable min-h-11 flex-1 rounded-xl bg-[var(--nc-card)] text-[15px] font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              data-testid="trash-files"
              disabled={selected.length === 0}
              onClick={() => setConfirming(true)}
              className="pressable mt-3 min-h-11 w-full rounded-xl bg-[var(--nc-card)] text-[15px] font-semibold disabled:opacity-40"
            >
              Move selected to trash
            </button>
          )}
        </>
      )}
    </Sheet>
  )
}
