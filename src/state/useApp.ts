import { createContext, useContext } from 'react'
import type { ConnectionBanner } from '../lib/connection'
import type { NoteTypeSlug } from '../lib/jobName'
import type { DriveListedFile } from '../lib/drive'
import type { Jobsite, JobsiteDraft, SavedNote, UploadMeta } from '../types'
import type { Tag } from '../config/brand'
import type { JobStatus } from '../lib/jobFolderMeta'

export type TabId = 'camera' | 'jobs' | 'uploads'
export type Intent = 'take' | 'dump' | 'voice'
export type Overlay = null | 'jobsites' | 'edit' | 'capture' | 'dump' | 'voice' | 'job-folder'

export type GeoState =
  | { status: 'idle' | 'locating' | 'denied' | 'unavailable' }
  | { status: 'ready'; latitude: number; longitude: number; accuracy: number | null }

export type AuthState =
  | { status: 'unconfigured' | 'needs_allowlist' | 'preview_blocked' | 'signed_out' | 'signing_in' | 'expired' | 'missing_scope' }
  | { status: 'signed_in'; email: string; expiresAt: number }
  | { status: 'denied'; email: string }

export type NearbySite = { id: string; name: string; distanceMeters: number }

export type NoteAttachment = { blob: Blob; mimeType: string }

export type AppApi = {
  tab: TabId
  setTab: (tab: TabId) => void
  jobsites: Jobsite[]
  savedNotes: SavedNote[]
  jobFolderId: string | null
  activeJobsite: Jobsite | null
  selectionSource: 'manual' | 'gps' | null
  nearby: NearbySite | null
  useNearby: () => void
  tag: Tag | null
  toggleTag: (tag: Tag) => void
  geo: GeoState
  auth: AuthState
  connection: ConnectionBanner | null
  online: boolean
  uploads: UploadMeta[]
  reviewIds: string[]
  previewUrls: Record<string, string>
  overlay: Overlay
  assignIds: string[]
  editJobsite: Jobsite | null
  reading: { done: number; total: number } | null
  syncing: boolean
  driveWarning: string | null
  driveInfo: string | null
  toast: string | null
  installHint: boolean
  dismissInstall: () => void
  openJobsites: (intent: Intent | null) => void
  openAddJobsite: () => void
  openEditJobsite: (id: string) => void
  openJobFolder: (id: string) => void
  closeOverlay: () => void
  selectJobsite: (id: string) => void
  saveJobsite: (draft: JobsiteDraft) => void
  removeJobsite: (id: string) => void
  beginAssign: (ids: string[]) => void
  takePhotos: () => void
  dumpPhotos: () => void
  onTakeFiles: (files: File[]) => Promise<void>
  onDumpFiles: (files: File[]) => Promise<void>
  updatePhotos: (ids: string[], patch: { jobsiteId?: string | null; tag?: Tag }) => Promise<void>
  sendDrafts: (ids: string[]) => Promise<void>
  discardDrafts: (ids: string[]) => Promise<void>
  openDraftReview: () => Promise<void>
  retry: (id: string) => Promise<void>
  retryFailed: () => Promise<void>
  retryAll: () => Promise<void>
  cancelUpload: (id: string) => Promise<void>
  removeUpload: (id: string) => Promise<void>
  clearFinished: () => Promise<void>
  openVoice: () => void
  saveNote: (
    text: string,
    attachments?: readonly NoteAttachment[],
    noteType?: { slug: NoteTypeSlug; label: string } | null,
  ) => Promise<boolean>
  copySavedNote: (id: string) => Promise<void>
  shareSavedNote: (id: string) => Promise<void>
  copyNoteText: (text: string) => Promise<void>
  shareNoteText: (title: string, text: string) => Promise<void>
  loadDriveJobNames: () => Promise<{ ok: true; names: string[] } | { ok: false; reason: string }>
  listJobDriveFiles: (jobsiteId: string) => Promise<{ ok: true; files: DriveListedFile[] } | { ok: false; message: string }>
  trashJobDriveFiles: (ids: string[]) => Promise<{ trashed: number; failed: string[] }>
  openJobsiteDrive: (id: string) => Promise<void>
  setJobStatus: (id: string, status: JobStatus) => Promise<void>
  signIn: (prompt?: 'select_account' | 'consent') => Promise<void>
  signOut: () => void
  syncDrive: () => Promise<void>
}

export const AppContext = createContext<AppApi | null>(null)

export function useApp(): AppApi {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppProvider')
  return value
}
