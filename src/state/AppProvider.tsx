import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, type ReactNode } from 'react'
import { brand, resolveTag, type Tag } from '../config/brand'
import { activeStorageKey, previewDriveBlockMessage, previewDriveFailureDetail } from '../config/environment'
import {
  deleteBlob,
  deleteJobsite,
  deleteUpload,
  getBlob,
  listJobsites,
  listSavedNotes,
  listUploads,
  putBlob,
  putJobsite,
  putUpload,
  rememberSavedNote,
  retargetJobsiteId,
} from '../lib/db'
import { DriveClient, type DriveListedFile } from '../lib/drive'
import { nearestJobsite } from '../lib/geo'
import { buildNoteAudioUpload, buildNoteUpload, buildPhotoUpload } from '../lib/ingest'
import { buildNoteAudioFilename, formatLocalStamp } from '../lib/filename'
import { stampMissingJobIds, type JobStatus } from '../lib/jobFolderMeta'
import {
  OFFLINE_STATUS_MESSAGE,
  STATUS_UNSAVED_MESSAGE,
  SYNC_STATUS_UNREAD_MESSAGE,
  activeJobs,
  changeJobStatus,
  isActiveJob,
  syncJobsFromFolders,
} from '../lib/jobVisibility'
import { remapJobsiteId, stableIdChanges } from '../lib/mergeJobsites'
import { jobNamePool, findSimilarJob } from '../lib/jobName'
import { cleanFolderName, normalizeName } from '../lib/normalize'
import { classifyUploadError, DriveAuthError } from '../lib/queuePolicy'
import { sendToDrive } from '../lib/sendToDrive'
import { connectionBanner } from '../lib/connection'
import { allowedEmails, driveConfigured } from '../lib/env'
import {
  acceptAccessToken,
  clearSession,
  clearSilentRedirectAttempt,
  isIos,
  isStandalone,
  loadExpiredEmail,
  loadSession,
  loginHint,
  markSessionExpired,
  peekSession,
  requestGoogleToken,
  silentRedirectAttemptedAt,
  startRedirectSignIn,
  takeRedirectResult,
} from '../lib/auth'
import { flushRenewWork, readRenewGate, subscribeRenewResume } from '../lib/renewGate'
import { decideRenewal, silentRedirectBounced, type RenewCause } from '../lib/renewal'
import type { Jobsite, JobsiteDraft, SavedNote, UploadMeta } from '../types'
import { openDumpPicker, openTakePicker } from './pickers'
import {
  AppContext,
  type AppApi,
  type AuthState,
  type GeoState,
  type Intent,
  type NearbySite,
  type NoteAttachment,
  type Overlay,
  type TabId,
} from './useApp'

const storageKey = activeStorageKey()
const LAST_KEY = `${storageKey}.lastJobsite`
const SOURCE_KEY = `${storageKey}.selectionSource`
const INSTALL_KEY = `${storageKey}.installDismissed`

type State = {
  tab: TabId
  jobsites: Jobsite[]
  uploads: UploadMeta[]
  savedNotes: SavedNote[]
  jobFolderId: string | null
  activeJobsiteId: string | null
  selectionSource: 'manual' | 'gps' | null
  nearby: NearbySite | null
  tag: Tag | null
  geo: GeoState
  auth: AuthState
  online: boolean
  overlay: Overlay
  intent: Intent | null
  assignIds: string[]
  editJobsiteId: string | null
  editReturn: 'jobsites' | null
  reviewIds: string[]
  previewUrls: Record<string, string>
  activeBatchId: string | null
  reading: { done: number; total: number } | null
  syncing: boolean
  driveWarning: string | null
  driveInfo: string | null
  toast: string | null
  installHint: boolean
}

type Action = Partial<State> | ((state: State) => Partial<State>)

function reduce(state: State, action: Action): State {
  const patch = typeof action === 'function' ? action(state) : action
  return { ...state, ...patch }
}

function initialTab(): 'camera' | 'jobs' | 'uploads' {
  if (import.meta.env.VITE_APP_ENV !== 'preview') return 'camera'
  try {
    return new URLSearchParams(window.location.search).get('previewTab') === 'uploads' ? 'uploads' : 'camera'
  } catch {
    return 'camera'
  }
}

function initialAuth(): AuthState {
  if (previewDriveBlockMessage()) return { status: 'preview_blocked' }
  if (!driveConfigured()) return { status: 'unconfigured' }
  if (allowedEmails().length === 0) return { status: 'needs_allowlist' }
  const session = loadSession()
  if (session) return { status: 'signed_in', email: session.email, expiresAt: session.expiresAt }
  const expiredEmail = loadExpiredEmail()
  if (expiredEmail) return { status: 'signed_in', email: expiredEmail, expiresAt: 0 }
  return { status: 'signed_out' }
}

function rememberSelection(id: string, source: 'manual' | 'gps'): void {
  localStorage.setItem(LAST_KEY, id)
  localStorage.setItem(SOURCE_KEY, source)
}

function devicePoint(geo: GeoState): { latitude: number; longitude: number } | null {
  if (geo.status !== 'ready') return null
  return { latitude: geo.latitude, longitude: geo.longitude }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reduce, undefined, (): State => {
    const storedId = localStorage.getItem(LAST_KEY)
    const storedSource = localStorage.getItem(SOURCE_KEY) === 'gps' ? 'gps' : 'manual'
    return {
      tab: initialTab(),
      jobsites: [],
      uploads: [],
      savedNotes: [],
      jobFolderId: null,
      activeJobsiteId: storedId,
      selectionSource: storedId ? storedSource : null,
      nearby: null,
      tag: null,
      geo: { status: 'idle' },
      auth: initialAuth(),
      online: navigator.onLine,
      overlay: null,
      intent: null,
      assignIds: [],
      editJobsiteId: null,
      editReturn: null,
      reviewIds: [],
      previewUrls: {},
      activeBatchId: null,
      reading: null,
      syncing: false,
      driveWarning: null,
      driveInfo: null,
      toast: null,
      installHint: false,
    }
  })
  const stateRef = useRef(state)
  const pumpRef = useRef<() => Promise<void>>(async () => undefined)
  const renewRef = useRef<(cause: RenewCause) => Promise<'none' | 'renewed' | 'deferred' | 'redirecting' | 'reconnect'>>(
    async () => 'none',
  )
  const syncRef = useRef<(token?: string) => Promise<void>>(async () => undefined)
  const driveRef = useRef<DriveClient | null>(null)
  const pumping = useRef(false)

  function replaceUpload(item: UploadMeta): void {
    dispatch((current) => ({
      uploads: current.uploads.some((upload) => upload.id === item.id)
        ? current.uploads.map((upload) => (upload.id === item.id ? item : upload))
        : [item, ...current.uploads],
    }))
  }

  async function syncFromDrive(token?: string): Promise<void> {
    if (previewDriveBlockMessage()) return
    const access = token ?? loadSession()?.accessToken
    if (!access) return
    dispatch({ syncing: true })
    try {
      const drive = new DriveClient(access)
      const inspected = await drive.inspectJobs()
      let folders = inspected.folders
      if (brand.features.archiveHide) {
        folders = await stampMissingJobIds(drive, stateRef.current.jobsites, folders, () => crypto.randomUUID())
      }
      const synced = syncJobsFromFolders(
        stateRef.current.jobsites,
        folders,
        Date.now(),
        () => crypto.randomUUID(),
        brand.features.archiveHide,
      )
      const changes = stableIdChanges(stateRef.current.jobsites, synced.jobs)
      let uploads = stateRef.current.uploads
      let savedNotes = stateRef.current.savedNotes
      let activeJobsiteId = stateRef.current.activeJobsiteId
      let editJobsiteId = stateRef.current.editJobsiteId
      let jobFolderId = stateRef.current.jobFolderId
      for (const change of changes) {
        await retargetJobsiteId(change.from, change.to)
        if (localStorage.getItem(LAST_KEY) === change.from) localStorage.setItem(LAST_KEY, change.to)
      }
      if (changes.length > 0) {
        uploads = uploads.map((item) => ({ ...item, jobsiteId: remapJobsiteId(item.jobsiteId, changes) }))
        savedNotes = savedNotes.map((note) => ({ ...note, jobsiteId: remapJobsiteId(note.jobsiteId, changes) }))
        activeJobsiteId = remapJobsiteId(activeJobsiteId, changes)
        editJobsiteId = remapJobsiteId(editJobsiteId, changes)
        jobFolderId = remapJobsiteId(jobFolderId, changes)
      }
      if (brand.features.archiveHide && activeJobsiteId) {
        const selected = synced.jobs.find((job) => job.id === activeJobsiteId)
        if (!selected || !isActiveJob(selected, true)) {
          if (localStorage.getItem(LAST_KEY) === activeJobsiteId) localStorage.removeItem(LAST_KEY)
          activeJobsiteId = null
        }
      }
      await Promise.all(synced.jobs.map((jobsite) => putJobsite(jobsite)))
      const added = synced.jobs.length - stateRef.current.jobsites.length
      const statusNote = synced.unread > 0 ? SYNC_STATUS_UNREAD_MESSAGE : null
      const driveInfo = [inspected.info, statusNote].filter((item): item is string => Boolean(item)).join(' ') || null
      const syncedLabel =
        inspected.folders.length > 0
          ? `Synced ${inspected.folders.length} jobsite folder${inspected.folders.length === 1 ? '' : 's'} from Drive.`
          : inspected.info ?? (added > 0 ? 'Jobsites updated from Drive.' : 'Drive folders checked.')
      dispatch({
        jobsites: synced.jobs.sort((a, b) => b.lastUsedAt - a.lastUsedAt),
        syncing: false,
        driveWarning: inspected.warning,
        driveInfo,
        activeJobsiteId,
        ...(changes.length > 0 ? { uploads, savedNotes, editJobsiteId, jobFolderId } : {}),
        toast: statusNote ? `${syncedLabel} ${statusNote}` : syncedLabel,
      })
    } catch (error) {
      const authExpired = error instanceof DriveAuthError
      if (authExpired) {
        driveRef.current = null
        const outcome = await renewRef.current('unauthorized')
        dispatch({ syncing: false })
        if (outcome === 'renewed') void syncRef.current()
        return
      }
      dispatch({
        syncing: false,
        toast: error instanceof Error ? error.message : 'Could not sync Drive folders.',
      })
    }
  }

  async function pump(): Promise<void> {
    if (pumping.current) return
    if (previewDriveBlockMessage()) return
    const session = loadSession()
    if (!session || !navigator.onLine) return
    if (stateRef.current.auth.status !== 'signed_in') return
    pumping.current = true
    if (!driveRef.current) driveRef.current = new DriveClient(session.accessToken)
    const drive = driveRef.current
    let restartPump = false
    try {
      for (;;) {
        if (!loadSession() || !navigator.onLine) break
        const all = await listUploads()
        const now = Date.now()
        const next = all
          .filter(
            (item) =>
              item.status === 'queued' &&
              item.jobsiteId &&
              (item.retryAfter == null || item.retryAfter <= now),
          )
          .sort((a, b) => a.createdAt - b.createdAt)[0]
        if (!next) break
        const claimed: UploadMeta = {
          ...next,
          tag: resolveTag(next.tag),
          status: 'uploading',
          progress: 0.02,
          error: null,
        }
        await putUpload(claimed)
        replaceUpload(claimed)
        const blob = await getBlob(claimed.id)
        const jobsite = (await listJobsites()).find((item) => item.id === claimed.jobsiteId)
        if (!blob || !jobsite || !claimed.jobsiteId) {
          const failed: UploadMeta = {
            ...claimed,
            status: 'failed',
            progress: 0,
            error: !blob
              ? 'The file is missing on this phone. Take or dump it again.'
              : 'That jobsite is no longer on this phone.',
          }
          await putUpload(failed)
          replaceUpload(failed)
          continue
        }
        try {
          let lastProgress = 0
          const result = await sendToDrive(
            drive,
            claimed,
            blob,
            jobsite,
            (value) => {
              const tick = Date.now()
              if (value < 1 && tick - lastProgress < 250) return
              lastProgress = tick
              const progressing = { ...claimed, progress: value }
              void putUpload(progressing)
              replaceUpload(progressing)
            },
            async (folderId, folderName) => {
              const updated: Jobsite = { ...jobsite, driveFolderId: folderId, driveFolderName: folderName }
              await putJobsite(updated)
              dispatch((current) => ({
                jobsites: current.jobsites.map((item) => (item.id === updated.id ? updated : item)),
              }))
            },
          )
          if (drive.warning.current) dispatch({ driveWarning: drive.warning.current })
          const keepText = claimed.kind === 'note' && claimed.mimeType.startsWith('text/')
          const settled: UploadMeta = {
            ...claimed,
            status: result.duplicate ? 'duplicate' : 'done',
            progress: 1,
            driveFileId: result.driveFileId || null,
            error: null,
            keepBlob: keepText,
          }
          if (!keepText) await deleteBlob(claimed.id)
          await putUpload(settled)
          replaceUpload(settled)
        } catch (error) {
          const decision = classifyUploadError(error, claimed.attempts + 1, Date.now())
          const updated: UploadMeta = {
            ...claimed,
            status: decision.status,
            attempts: decision.attempts,
            retryAfter: decision.retryAfter,
            error: decision.error,
            progress: 0,
          }
          await putUpload(updated)
          replaceUpload(updated)
          if (decision.authExpired) {
            driveRef.current = null
            const outcome = await renewRef.current('unauthorized')
            if (outcome === 'renewed') restartPump = true
          }
          if (decision.retryAfter != null) {
            const wait = Math.max(500, decision.retryAfter - Date.now())
            window.setTimeout(() => void pumpRef.current(), wait)
          }
          if (decision.stop) break
        }
      }
    } finally {
      pumping.current = false
    }
    if (restartPump) void pumpRef.current()
  }

  useLayoutEffect(() => {
    stateRef.current = state
    syncRef.current = syncFromDrive
    pumpRef.current = pump
    renewRef.current = attemptSilentRenew
  })

  useEffect(() => {
    let cancel = false
    void (async () => {
      const [jobsites, uploads, savedNotes] = await Promise.all([listJobsites(), listUploads(), listSavedNotes()])
      if (cancel) return
      const storedId = localStorage.getItem(LAST_KEY)
      const storedJob = storedId ? (jobsites.find((jobsite) => jobsite.id === storedId) ?? null) : null
      const active = storedJob && isActiveJob(storedJob, brand.features.archiveHide) ? storedJob.id : null
      if (storedId && !active) localStorage.removeItem(LAST_KEY)
      dispatch({
        jobsites,
        uploads: uploads.map((item) => ({ ...item, tag: resolveTag(item.tag) })),
        savedNotes,
        activeJobsiteId: active,
        selectionSource: active ? (localStorage.getItem(SOURCE_KEY) === 'gps' ? 'gps' : 'manual') : null,
        installHint: isIos() && !isStandalone() && localStorage.getItem(INSTALL_KEY) !== '1',
      })
      if (import.meta.env.VITE_APP_ENV === 'preview') {
        const url = new URL(window.location.href)
        if (url.searchParams.has('previewTab')) {
          url.searchParams.delete('previewTab')
          const next = `${url.pathname}${url.search}${url.hash}`
          window.history.replaceState(window.history.state, '', next)
        }
      }
      if (previewDriveBlockMessage()) return
      const redirect = takeRedirectResult()
      if (redirect?.type === 'success') {
        try {
          const accepted = await acceptAccessToken(redirect.accessToken, redirect.expiresIn, redirect.scope)
          if (cancel) return
          if (!accepted.ok) {
            dispatch({
              auth: accepted.reason === 'scope' ? { status: 'missing_scope' } : { status: 'denied', email: accepted.email ?? '' },
            })
          } else {
            dispatch({
              auth: { status: 'signed_in', email: accepted.session.email, expiresAt: accepted.session.expiresAt },
              toast: `Connected as ${accepted.session.email}`,
            })
            void syncRef.current(accepted.session.accessToken)
            void pumpRef.current()
          }
        } catch (error) {
          dispatch({
            auth: { status: 'signed_out' },
            toast: error instanceof Error ? error.message : 'Google sign-in failed.',
          })
        }
      } else if (redirect?.type === 'error') {
        dispatch({
          auth: { status: 'signed_out' },
          toast: redirect.error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed.',
        })
      } else if (redirect?.type === 'state_mismatch') {
        dispatch({
          auth: { status: 'signed_out' },
          toast: 'Google sign-in could not be verified. Try connecting again.',
        })
      } else if (loginHint()) {
        const peeked = peekSession()
        const left = peeked ? peeked.expiresAt - Date.now() : 0
        const outcome = await renewRef.current(peeked && left > 5 * 60_000 ? 'proactive' : 'foreground')
        if ((outcome === 'none' || outcome === 'renewed') && loadSession()) {
          void syncRef.current()
          void pumpRef.current()
        }
      }
    })()
    return () => {
      cancel = true
    }
  }, [])

  useEffect(() => {
    if (state.auth.status !== 'signed_in') return
    const session = peekSession()
    if (!session) return
    const wait = Math.max(0, session.expiresAt - 5 * 60_000 - Date.now())
    const timer = window.setTimeout(() => {
      void renewRef.current('proactive').then((outcome) => {
        if (outcome === 'renewed') void pumpRef.current()
      })
    }, wait)
    return () => window.clearTimeout(timer)
  }, [state.auth])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      void renewRef.current('foreground').then((outcome) => {
        if (outcome === 'renewed' || (outcome === 'none' && loadSession())) void pumpRef.current()
      })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  useEffect(() => {
    return subscribeRenewResume(() => {
      void renewRef.current('foreground').then((outcome) => {
        if (outcome === 'renewed' || (outcome === 'none' && loadSession())) void pumpRef.current()
      })
    })
  }, [])

  useEffect(() => {
    if (!navigator.geolocation) {
      dispatch({ geo: { status: 'unavailable' } })
      return
    }
    dispatch({ geo: { status: 'locating' } })
    navigator.geolocation.getCurrentPosition(
      (position) => {
        dispatch({
          geo: {
            status: 'ready',
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          },
        })
      },
      (error) => {
        dispatch({ geo: { status: error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable' } })
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    )
  }, [])

  useEffect(() => {
    const onOnline = () => {
      dispatch({ online: true })
      void pumpRef.current()
    }
    const onOffline = () => dispatch({ online: false })
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  useEffect(() => {
    if (!state.toast) return
    const id = window.setTimeout(() => dispatch({ toast: null }), 4200)
    return () => window.clearTimeout(id)
  }, [state.toast])

  useEffect(() => {
    if (state.geo.status !== 'ready') return
    const nearest = nearestJobsite(activeJobs(state.jobsites, brand.features.archiveHide), state.geo, brand.matchRadiusMeters)
    if (!state.activeJobsiteId && nearest) {
      rememberSelection(nearest.jobsite.id, 'gps')
      dispatch({ activeJobsiteId: nearest.jobsite.id, selectionSource: 'gps', nearby: null })
      return
    }
    const nextNearby: NearbySite | null =
      state.activeJobsiteId && nearest && nearest.jobsite.id !== state.activeJobsiteId
        ? { id: nearest.jobsite.id, name: nearest.jobsite.name, distanceMeters: nearest.distanceMeters }
        : null
    const same =
      (nextNearby == null && state.nearby == null) ||
      (nextNearby != null &&
        state.nearby != null &&
        nextNearby.id === state.nearby.id &&
        Math.abs(nextNearby.distanceMeters - state.nearby.distanceMeters) < 1)
    if (!same) dispatch({ nearby: nextNearby })
  }, [state.geo, state.jobsites, state.activeJobsiteId, state.nearby])

  useEffect(() => {
    if (!brand.features.archiveHide || state.jobsites.length === 0 || !state.activeJobsiteId) return
    const current = state.jobsites.find((job) => job.id === state.activeJobsiteId)
    if (current && isActiveJob(current, true)) return
    if (localStorage.getItem(LAST_KEY) === state.activeJobsiteId) localStorage.removeItem(LAST_KEY)
    dispatch({ activeJobsiteId: null, selectionSource: null })
  }, [state.jobsites, state.activeJobsiteId])

  function revokePreviews(urls: Record<string, string>): void {
    for (const url of Object.values(urls)) {
      if (url) URL.revokeObjectURL(url)
    }
  }

  async function updatePhotos(ids: string[], patch: { jobsiteId?: string | null; tag?: Tag }): Promise<void> {
    const idSet = new Set(ids)
    const jobsite =
      patch.jobsiteId != null ? stateRef.current.jobsites.find((item) => item.id === patch.jobsiteId) : undefined
    const next = stateRef.current.uploads.map((item) => {
      if (!idSet.has(item.id)) return item
      const jobsiteChanged = patch.jobsiteId !== undefined
      return {
        ...item,
        jobsiteId: jobsiteChanged ? (patch.jobsiteId ?? null) : item.jobsiteId,
        jobsiteName: jobsiteChanged ? (jobsite?.name ?? null) : item.jobsiteName,
        tag: patch.tag ?? item.tag,
        suggestionSource: jobsiteChanged ? 'selected' : item.suggestionSource,
        distanceMeters: jobsiteChanged ? null : item.distanceMeters,
        hint: jobsiteChanged
          ? item.gpsSource === 'exif'
            ? 'You picked this project. The photo location is still stored with the file.'
            : 'You picked this project. Where you are standing was not used.'
          : item.hint,
      } satisfies UploadMeta
    })
    dispatch({ uploads: next })
    await Promise.all(next.filter((item) => idSet.has(item.id)).map((item) => putUpload(item)))
  }

  function selectJobsite(id: string): void {
    const current = stateRef.current
    if (current.assignIds.length > 0) {
      void updatePhotos(current.assignIds, { jobsiteId: id })
      dispatch({ overlay: 'dump', assignIds: [], intent: null })
      return
    }
    const jobsite = current.jobsites.find((item) => item.id === id)
    if (!jobsite || !isActiveJob(jobsite, brand.features.archiveHide)) return
    const updated = { ...jobsite, lastUsedAt: Date.now() }
    void putJobsite(updated)
    rememberSelection(id, 'manual')
    const intent = current.intent
    dispatch((snapshot) => ({
      jobsites: snapshot.jobsites.map((item) => (item.id === id ? updated : item)),
      activeJobsiteId: id,
      selectionSource: 'manual',
      nearby: snapshot.nearby?.id === id ? null : snapshot.nearby,
      intent: null,
      overlay: intent === 'voice' ? 'voice' : null,
    }))
    if (intent === 'take') openTakePicker()
    if (intent === 'dump') openDumpPicker()
  }

  async function saveJobsite(draft: JobsiteDraft): Promise<void> {
    const name = cleanFolderName(draft.name)
    if (!name) {
      dispatch({ toast: 'Give the jobsite a name.' })
      return
    }
    const current = stateRef.current
    const duplicate = current.jobsites.find(
      (jobsite) => normalizeName(jobsite.name) === normalizeName(name) && jobsite.id !== draft.id,
    )
    if (duplicate) {
      dispatch({ toast: `${duplicate.name} is already on this phone.` })
      return
    }
    const existing = draft.id ? current.jobsites.find((jobsite) => jobsite.id === draft.id) : undefined
    const nameChanged = !existing || normalizeName(existing.name) !== normalizeName(name)
    if (nameChanged) {
      const remote = await lookupDriveJobNames()
      if (remote.ok) {
        const pool = jobNamePool(current.jobsites, remote.names, existing?.id ?? null)
        const clash = findSimilarJob(name, pool, existing?.id ?? null)
        if (clash?.exact) {
          dispatch({ toast: `${clash.name} is already a job on this phone or a folder in Drive.` })
          return
        }
      }
    }
    const id = existing?.id ?? crypto.randomUUID()
    const now = Date.now()
    let driveFolderName = existing?.driveFolderName ?? null
    let driveWebViewLink = existing?.driveWebViewLink ?? null
    let renameWarning: string | null = null
    const renamed = Boolean(existing?.driveFolderId) && normalizeName(existing?.name ?? '') !== normalizeName(name)
    if (renamed && existing?.driveFolderId) {
      const session = loadSession()
      const previousLabel = existing.driveFolderName || existing.name
      if (!session) {
        renameWarning = `Saved on this phone as “${name}”. Drive still calls the folder “${previousLabel}” because Google isn’t connected.`
      } else {
        try {
          const drive = driveRef.current ?? new DriveClient(session.accessToken)
          driveRef.current = drive
          driveFolderName = await drive.renameFolder(existing.driveFolderId, name)
          driveWebViewLink = (await drive.folderWebLink(existing.driveFolderId)) ?? driveWebViewLink
        } catch (error) {
          renameWarning = `Saved on this phone as “${name}”, but Drive could not rename “${previousLabel}”. ${
            error instanceof Error ? error.message : 'Try again when you are online.'
          }`
        }
      }
    }
    const jobsite: Jobsite = {
      id,
      name,
      address: draft.address.trim(),
      latitude: draft.latitude,
      longitude: draft.longitude,
      driveFolderId: existing?.driveFolderId ?? null,
      driveFolderName,
      driveWebViewLink,
      status: existing?.status,
      createdAt: existing?.createdAt ?? now,
      lastUsedAt: now,
    }
    void putJobsite(jobsite)
    if (renameWarning) {
      dispatch({ toast: renameWarning })
    } else if (renamed) {
      dispatch({ toast: `Drive folder renamed to ${driveFolderName || name}.` })
    }
    rememberSelection(id, 'manual')
    if (current.assignIds.length > 0 && !existing) {
      void updatePhotos(current.assignIds, { jobsiteId: id })
      dispatch((snapshot) => ({
        jobsites: [jobsite, ...snapshot.jobsites],
        activeJobsiteId: id,
        selectionSource: 'manual',
        assignIds: [],
        intent: null,
        overlay: 'dump',
        editJobsiteId: null,
      }))
      return
    }
    const intent = current.intent
    const backToList = Boolean(existing) && current.editReturn === 'jobsites' && !intent
    dispatch((snapshot) => ({
      jobsites: existing
        ? snapshot.jobsites.map((item) => (item.id === id ? jobsite : item))
        : [jobsite, ...snapshot.jobsites],
      activeJobsiteId: id,
      selectionSource: 'manual',
      intent: null,
      editJobsiteId: null,
      overlay: intent === 'voice' ? 'voice' : backToList ? 'jobsites' : null,
    }))
    if (intent === 'take') openTakePicker()
    if (intent === 'dump') openDumpPicker()
  }

  function removeJobsite(id: string): void {
    const current = stateRef.current
    const jobsite = current.jobsites.find((item) => item.id === id)
    if (!jobsite) return
    if (jobsite.driveFolderId) {
      dispatch({ toast: 'This jobsite is already in Drive. It stays in the list so uploads do not fork a second folder.' })
      return
    }
    if (current.uploads.some((item) => item.jobsiteId === id && item.status !== 'done' && item.status !== 'duplicate')) {
      dispatch({ toast: 'Send or discard the queued photos for this jobsite first.' })
      return
    }
    void deleteJobsite(id)
    if (localStorage.getItem(LAST_KEY) === id) localStorage.removeItem(LAST_KEY)
    dispatch((snapshot) => ({
      jobsites: snapshot.jobsites.filter((item) => item.id !== id),
      activeJobsiteId: snapshot.activeJobsiteId === id ? null : snapshot.activeJobsiteId,
      overlay: null,
    }))
  }

  async function onTakeFiles(files: File[]): Promise<void> {
    const file = files[0]
    if (!file) return
    const current = stateRef.current
    const selectedRaw = current.jobsites.find((item) => item.id === current.activeJobsiteId) ?? null
    const selected = selectedRaw && isActiveJob(selectedRaw, brand.features.archiveHide) ? selectedRaw : null
    if (!selected) {
      dispatch({ toast: 'Choose a jobsite before taking photos.', overlay: 'jobsites', intent: 'take' })
      return
    }
    const batchId = current.overlay === 'capture' && current.activeBatchId ? current.activeBatchId : crypto.randomUUID()
    const built = await buildPhotoUpload({
      file,
      mode: 'capture',
      device: devicePoint(current.geo),
      jobsites: activeJobs(current.jobsites, brand.features.archiveHide),
      selected,
      tag: current.tag,
      batchId,
    })
    if (built.skipped === 'duplicate') {
      dispatch({ toast: 'That photo is already queued for this jobsite.' })
      return
    }
    if (built.skipped === 'failed-existing') {
      dispatch({ toast: 'That photo is already in Uploads and needs a retry.', tab: 'uploads' })
      return
    }
    await putUpload(built.meta)
    await putBlob(built.meta.id, built.blob)
    const url = URL.createObjectURL(built.blob)
    dispatch((snapshot) => ({
      uploads: [built.meta, ...snapshot.uploads.filter((item) => item.id !== built.meta.id)],
      overlay: 'capture',
      activeBatchId: batchId,
      reviewIds: snapshot.overlay === 'capture' ? [...snapshot.reviewIds, built.meta.id] : [built.meta.id],
      previewUrls: { ...snapshot.previewUrls, [built.meta.id]: url },
    }))
  }

  async function onDumpFiles(files: File[]): Promise<void> {
    if (files.length === 0) return
    const batchId = crypto.randomUUID()
    const current = stateRef.current
    const selectedRaw = current.jobsites.find((item) => item.id === current.activeJobsiteId) ?? null
    const selected = selectedRaw && isActiveJob(selectedRaw, brand.features.archiveHide) ? selectedRaw : null
    const metas: UploadMeta[] = []
    const previews: Record<string, string> = {}
    let skipped = 0
    dispatch({ reading: { done: 0, total: files.length } })
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]
      if (!file) continue
      dispatch({ reading: { done: index, total: files.length } })
      const built = await buildPhotoUpload({
        file,
        mode: 'dump',
        device: null,
        jobsites: activeJobs(stateRef.current.jobsites, brand.features.archiveHide),
        selected,
        tag: stateRef.current.tag,
        batchId,
      })
      if (built.skipped || metas.some((item) => item.contentHash === built.meta.contentHash)) {
        skipped += 1
        continue
      }
      await putUpload(built.meta)
      await putBlob(built.meta.id, built.blob)
      previews[built.meta.id] = URL.createObjectURL(built.blob)
      metas.push(built.meta)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    }
    dispatch((snapshot) => ({
      reading: null,
      uploads: [...metas, ...snapshot.uploads],
      overlay: metas.length > 0 ? 'dump' : snapshot.overlay,
      reviewIds: metas.map((item) => item.id),
      previewUrls: { ...snapshot.previewUrls, ...previews },
      activeBatchId: batchId,
      toast:
        skipped > 0
          ? `Skipped ${skipped} photo${skipped === 1 ? '' : 's'} already on this phone.`
          : metas.length === 0
            ? 'Nothing new to add.'
            : snapshot.toast,
    }))
  }

  async function sendDrafts(ids: string[]): Promise<void> {
    const idSet = new Set(ids)
    const chosen = stateRef.current.uploads.filter((item) => idSet.has(item.id))
    if (chosen.length === 0) return
    if (chosen.some((item) => !item.jobsiteId)) {
      dispatch({ toast: 'Every photo needs a jobsite before it can be queued.' })
      return
    }
    const queued = chosen.map((item) => ({
      ...item,
      status: 'queued' as const,
      error: null,
      attempts: 0,
      retryAfter: null,
    }))
    await Promise.all(queued.map((item) => putUpload(item)))
    const urls = stateRef.current.previewUrls
    revokePreviews(urls)
    const connected = stateRef.current.auth.status === 'signed_in'
    dispatch((snapshot) => ({
      uploads: snapshot.uploads.map((item) => queued.find((next) => next.id === item.id) ?? item),
      overlay: null,
      reviewIds: [],
      previewUrls: {},
      activeBatchId: null,
      tab: 'uploads',
      toast: connected
        ? `Queued ${queued.length} for Google Drive.`
        : `Saved ${queued.length} on this phone. Nothing is marked sent until Google Drive is connected.`,
    }))
    void pumpRef.current()
  }

  async function discardDrafts(ids: string[]): Promise<void> {
    const idSet = new Set(ids)
    await Promise.all([...idSet].map((id) => deleteUpload(id)))
    const urls = { ...stateRef.current.previewUrls }
    for (const id of idSet) {
      const url = urls[id]
      if (url) URL.revokeObjectURL(url)
      delete urls[id]
    }
    dispatch((snapshot) => ({
      uploads: snapshot.uploads.filter((item) => !idSet.has(item.id)),
      reviewIds: snapshot.reviewIds.filter((id) => !idSet.has(id)),
      previewUrls: urls,
      overlay: snapshot.reviewIds.every((id) => idSet.has(id)) ? null : snapshot.overlay,
    }))
  }

  async function openDraftReview(): Promise<void> {
    const drafts = stateRef.current.uploads.filter((item) => item.status === 'draft' && item.kind === 'photo')
    if (drafts.length === 0) {
      dispatch({ toast: 'No unsent photos.' })
      return
    }
    const previews: Record<string, string> = {}
    for (const draft of drafts) {
      const blob = await getBlob(draft.id)
      if (blob) previews[draft.id] = URL.createObjectURL(blob)
    }
    revokePreviews(stateRef.current.previewUrls)
    dispatch({
      overlay: 'dump',
      reviewIds: drafts.map((item) => item.id),
      previewUrls: previews,
    })
  }

  async function retry(id: string): Promise<void> {
    const item = stateRef.current.uploads.find((upload) => upload.id === id)
    if (!item) return
    const queued: UploadMeta = { ...item, status: 'queued', error: null, attempts: 0, retryAfter: null }
    await putUpload(queued)
    replaceUpload(queued)
    void pumpRef.current()
  }

  async function retryFailed(): Promise<void> {
    const failed = stateRef.current.uploads.filter((item) => item.status === 'failed')
    await Promise.all(
      failed.map((item) => putUpload({ ...item, status: 'queued', error: null, attempts: 0, retryAfter: null })),
    )
    dispatch((snapshot) => ({
      uploads: snapshot.uploads.map((item) =>
        item.status === 'failed' ? { ...item, status: 'queued', error: null, attempts: 0, retryAfter: null } : item,
      ),
    }))
    void pumpRef.current()
  }

  async function clearFinished(): Promise<void> {
    const finished = stateRef.current.uploads.filter((item) => item.status === 'done' || item.status === 'duplicate')
    for (const item of finished) {
      if (item.kind !== 'note' || !item.mimeType.startsWith('text/') || !item.jobsiteId) continue
      if (stateRef.current.savedNotes.some((note) => note.id === item.id)) continue
      const blob = await getBlob(item.id)
      if (!blob) continue
      await rememberSavedNote({
        id: item.id,
        jobsiteId: item.jobsiteId,
        jobsiteName: item.jobsiteName ?? '',
        filename: item.filename,
        noteTypeLabel: null,
        text: await blob.text(),
        createdAt: item.createdAt,
      })
    }
    await Promise.all(finished.map((item) => deleteUpload(item.id)))
    const savedNotes = await listSavedNotes()
    const ids = new Set(finished.map((item) => item.id))
    dispatch((snapshot) => ({
      uploads: snapshot.uploads.filter((item) => !ids.has(item.id)),
      savedNotes,
    }))
  }

  async function saveNote(
    text: string,
    attachments: readonly NoteAttachment[] = [],
    noteType?: { slug: string; label: string } | null,
  ): Promise<boolean> {
    const files = attachments.filter((item) => item.blob.size > 0)
    const trimmed = text.trim()
    if (!trimmed && files.length === 0) {
      dispatch({ toast: 'Write or dictate a note first.' })
      return false
    }
    const jobsiteRaw = stateRef.current.jobsites.find((item) => item.id === stateRef.current.activeJobsiteId) ?? null
    const jobsite = jobsiteRaw && isActiveJob(jobsiteRaw, brand.features.archiveHide) ? jobsiteRaw : null
    if (!jobsite) {
      dispatch({ toast: 'Choose a jobsite for this note.', overlay: 'jobsites', intent: 'voice' })
      return false
    }
    const now = new Date()
    const stamp = formatLocalStamp(now)
    const batchId = crypto.randomUUID()
    const audioFilenames = files.map((file, index) =>
      buildNoteAudioFilename(stamp, file.mimeType || file.blob.type, index + 1),
    )
    const takenFilenames = [
      ...stateRef.current.savedNotes.filter((note) => note.jobsiteId === jobsite.id).map((note) => note.filename),
      ...stateRef.current.uploads.filter((item) => item.jobsiteId === jobsite.id).map((item) => item.filename),
    ]
    const textBuilt = await buildNoteUpload({
      text: trimmed || 'No transcript. The audio recording is attached.',
      jobsite,
      now,
      audioFilenames,
      batchId,
      noteTypeLabel: noteType?.label ?? null,
      noteSlug: noteType?.slug ?? null,
      takenFilenames,
    })
    const remembered: SavedNote = {
      id: textBuilt.meta.id,
      jobsiteId: jobsite.id,
      jobsiteName: jobsite.name,
      filename: textBuilt.meta.filename,
      noteTypeLabel: noteType?.label ?? null,
      text: await textBuilt.blob.text(),
      createdAt: textBuilt.meta.createdAt,
    }
    await rememberSavedNote(remembered)
    const audioBuilt = await Promise.all(
      files.map((file, index) =>
        buildNoteAudioUpload({
          blob: file.blob,
          mimeType: file.mimeType || file.blob.type,
          jobsite,
          now,
          part: index + 1,
          batchId,
        }),
      ),
    )
    const built = [textBuilt, ...audioBuilt]
    await Promise.all(built.map(async (item) => {
      await putUpload(item.meta)
      await putBlob(item.meta.id, item.blob)
    }))
    const connected = stateRef.current.auth.status === 'signed_in'
    const audioNote = files.length > 0 ? ' Transcript and audio queued.' : ''
    const savedNotes = await listSavedNotes()
    dispatch((snapshot) => ({
      uploads: [...built.map((item) => item.meta), ...snapshot.uploads],
      savedNotes,
      overlay: null,
      toast: connected
        ? `Note queued for ${jobsite.name}.${audioNote}`
        : `Note saved on this phone for ${jobsite.name}. It is not in Drive yet.`,
    }))
    void pumpRef.current()
    return true
  }

  async function attemptSilentRenew(
    cause: RenewCause,
  ): Promise<'none' | 'renewed' | 'deferred' | 'redirecting' | 'reconnect'> {
    const gate = readRenewGate()
    const peeked = peekSession()
    const fresh = peeked != null && peeked.expiresAt - Date.now() > 60_000
    const bounced = silentRedirectBounced(silentRedirectAttemptedAt(), Date.now(), fresh)
    const decision = decideRenewal({
      now: Date.now(),
      expiresAt: fresh ? peeked.expiresAt : null,
      hint: loginHint(),
      standalone: isStandalone(),
      foreground: document.visibilityState === 'visible',
      recording: gate.recording,
      unsavedText: gate.unsavedText,
      silentFailed: bounced,
      missingScope: stateRef.current.auth.status === 'missing_scope',
      cause,
    })
    if (decision.type === 'none') return 'none'
    if (decision.type === 'wait') return 'deferred'
    if (decision.type === 'reconnect') {
      clearSilentRedirectAttempt()
      if (stateRef.current.auth.status !== 'missing_scope') markSessionExpired()
      dispatch({
        auth: { status: decision.prompt === 'consent' ? 'missing_scope' : 'expired' },
      })
      return 'reconnect'
    }
    if (decision.type === 'silent-redirect') {
      await flushRenewWork()
      startRedirectSignIn({ prompt: null, loginHint: decision.hint })
      return 'redirecting'
    }
    const result = await requestGoogleToken('', decision.hint)
    if (result.type === 'token') {
      const accepted = await acceptAccessToken(result.accessToken, result.expiresIn, result.scope)
      if (!accepted.ok) {
        dispatch({
          auth: accepted.reason === 'scope' ? { status: 'missing_scope' } : { status: 'denied', email: accepted.email ?? '' },
        })
        return 'reconnect'
      }
      clearSilentRedirectAttempt()
      driveRef.current = null
      dispatch({
        auth: { status: 'signed_in', email: accepted.session.email, expiresAt: accepted.session.expiresAt },
      })
      return 'renewed'
    }
    if (result.type === 'redirect') return 'redirecting'
    markSessionExpired()
    dispatch({ auth: { status: 'expired' } })
    return 'reconnect'
  }

  async function signIn(prompt: 'select_account' | 'consent' = 'select_account'): Promise<void> {
    const previous = stateRef.current.auth
    dispatch({ auth: { status: 'signing_in' } })
    try {
      const result = await requestGoogleToken(prompt, loginHint())
      if (result.type === 'redirect') return
      if (result.type !== 'token') {
        dispatch({ auth: previous })
        return
      }
      const accepted = await acceptAccessToken(result.accessToken, result.expiresIn, result.scope)
      if (!accepted.ok) {
        dispatch({
          auth: accepted.reason === 'scope' ? { status: 'missing_scope' } : { status: 'denied', email: accepted.email ?? '' },
        })
        return
      }
      dispatch({
        auth: { status: 'signed_in', email: accepted.session.email, expiresAt: accepted.session.expiresAt },
        toast: `Connected as ${accepted.session.email}`,
      })
      void syncRef.current(accepted.session.accessToken)
      void pumpRef.current()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Google sign-in failed.'
      dispatch({
        auth: previous,
        toast: message === 'Sign-in window closed.' ? null : message,
      })
    }
  }

  function signOut(): void {
    clearSession()
    driveRef.current = null
    dispatch({ auth: { status: 'signed_out' }, toast: 'Signed out of Google Drive. Queued photos stay on this phone.' })
  }

  function closeOverlay(): void {
    const current = stateRef.current
    const reviewing = current.overlay === 'capture' || current.overlay === 'dump'
    if (reviewing) {
      revokePreviews(current.previewUrls)
      dispatch({
        overlay: null,
        reviewIds: [],
        previewUrls: {},
        activeBatchId: null,
        intent: null,
        assignIds: [],
        toast: current.reviewIds.length > 0 ? 'Photos stay in Uploads until you send or discard them.' : current.toast,
      })
      return
    }
    if (current.overlay === 'edit' && current.editReturn === 'jobsites') {
      dispatch({ overlay: 'jobsites', editJobsiteId: null, intent: current.intent })
      return
    }
    dispatch({ overlay: null, intent: null, assignIds: [], editJobsiteId: null, jobFolderId: null })
  }

  async function lookupDriveJobNames(): Promise<{ ok: true; names: string[] } | { ok: false; reason: string }> {
    if (!navigator.onLine) return { ok: false, reason: 'Offline. Checked jobs on this phone only.' }
    const session = loadSession()
    if (!session || stateRef.current.auth.status !== 'signed_in') {
      return { ok: false, reason: 'Drive isn’t connected. Checked jobs on this phone only.' }
    }
    try {
      const drive = driveRef.current ?? new DriveClient(session.accessToken)
      driveRef.current = drive
      const inspected = await drive.inspectJobs()
      return { ok: true, names: inspected.folders.map((folder) => folder.name) }
    } catch {
      return { ok: false, reason: 'Couldn’t read Drive folders. Checked jobs on this phone only.' }
    }
  }

  async function copyNoteText(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text)
      dispatch({ toast: 'Note copied.' })
    } catch {
      dispatch({ toast: 'Could not copy. Try Share, or copy the text from Drive.' })
    }
  }

  async function shareNoteText(title: string, text: string): Promise<void> {
    if (typeof navigator.share !== 'function') {
      dispatch({ toast: 'Sharing is not available in this browser. Use Copy.' })
      return
    }
    try {
      await navigator.share({ title, text })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      dispatch({ toast: 'Could not open the share sheet.' })
    }
  }

  async function listJobDriveFiles(
    jobsiteId: string,
  ): Promise<{ ok: true; files: DriveListedFile[] } | { ok: false; message: string }> {
    const jobsite = stateRef.current.jobsites.find((item) => item.id === jobsiteId)
    if (!jobsite?.driveFolderId) {
      return { ok: false, message: 'This job is not in Drive yet. The folder appears after the first upload.' }
    }
    if (!navigator.onLine) return { ok: false, message: 'You’re offline, so Drive files can’t be listed.' }
    const session = loadSession()
    if (!session) return { ok: false, message: 'Connect Google Drive to list this job’s files.' }
    try {
      const drive = driveRef.current ?? new DriveClient(session.accessToken)
      driveRef.current = drive
      return { ok: true, files: await drive.listJobFiles(jobsite.driveFolderId) }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not list Drive files.'
      return { ok: false, message }
    }
  }

  async function trashJobDriveFiles(ids: string[]): Promise<{ trashed: number; failed: string[] }> {
    const session = loadSession()
    if (!session) return { trashed: 0, failed: ids.map(() => 'Drive isn’t connected.') }
    const drive = driveRef.current ?? new DriveClient(session.accessToken)
    driveRef.current = drive
    const failed: string[] = []
    let trashed = 0
    for (const id of ids) {
      try {
        await drive.trashFile(id)
        trashed += 1
      } catch (error) {
        failed.push(error instanceof Error ? error.message : 'Could not trash that file.')
      }
    }
    return { trashed, failed }
  }

  async function copySavedNote(id: string): Promise<void> {
    const item = stateRef.current.uploads.find((row) => row.id === id)
    if (!item || item.kind !== 'note' || item.mimeType.startsWith('audio/')) return
    const blob = await getBlob(id)
    if (!blob) {
      dispatch({ toast: 'That note is no longer stored on this phone.' })
      return
    }
    try {
      await navigator.clipboard.writeText(await blob.text())
      dispatch({ toast: 'Note copied.' })
    } catch {
      dispatch({ toast: 'Could not copy. Try Share, or copy the text from Drive.' })
    }
  }

  async function shareSavedNote(id: string): Promise<void> {
    const item = stateRef.current.uploads.find((row) => row.id === id)
    if (!item || item.kind !== 'note' || item.mimeType.startsWith('audio/')) return
    const blob = await getBlob(id)
    if (!blob) {
      dispatch({ toast: 'That note is no longer stored on this phone.' })
      return
    }
    const text = await blob.text()
    if (typeof navigator.share !== 'function') {
      dispatch({ toast: 'Sharing is not available in this browser. Use Copy.' })
      return
    }
    try {
      await navigator.share({ title: item.filename, text })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      dispatch({ toast: 'Could not open the share sheet.' })
    }
  }

  async function openJobsiteDrive(id: string): Promise<void> {
    const jobsite = stateRef.current.jobsites.find((item) => item.id === id)
    if (!jobsite?.driveFolderId) {
      dispatch({ toast: 'This job is not in Drive yet. The folder appears after the first photo or note uploads.' })
      return
    }
    const fallback = `https://drive.google.com/drive/folders/${jobsite.driveFolderId}`
    let url = jobsite.driveWebViewLink || ''
    if (!url) {
      const session = loadSession()
      if (session) {
        try {
          const drive = driveRef.current ?? new DriveClient(session.accessToken)
          driveRef.current = drive
          url = (await drive.folderWebLink(jobsite.driveFolderId)) || ''
          if (url) {
            const updated: Jobsite = { ...jobsite, driveWebViewLink: url }
            await putJobsite(updated)
            dispatch((current) => ({
              jobsites: current.jobsites.map((item) => (item.id === id ? updated : item)),
            }))
          }
        } catch {
          url = ''
        }
      }
    }
    window.open(url || fallback, '_blank', 'noopener,noreferrer')
    if (!url) dispatch({ toast: 'Opened the folder address. Connect Google Drive if the page asks you to sign in.' })
  }

  async function setJobStatus(id: string, next: JobStatus): Promise<void> {
    if (!brand.features.archiveHide) return
    const commit = async (job: Jobsite, status: JobStatus): Promise<void> => {
      const updated: Jobsite = { ...job, status }
      await putJobsite(updated)
      const leaving = status !== 'active'
      if (leaving && localStorage.getItem(LAST_KEY) === id) localStorage.removeItem(LAST_KEY)
      dispatch((snapshot) => ({
        jobsites: snapshot.jobsites.map((item) => (item.id === id ? updated : item)),
        activeJobsiteId: leaving && snapshot.activeJobsiteId === id ? null : snapshot.activeJobsiteId,
        selectionSource: leaving && snapshot.activeJobsiteId === id ? null : snapshot.selectionSource,
        editJobsiteId: leaving && snapshot.overlay === 'edit' && snapshot.editJobsiteId === id ? null : snapshot.editJobsiteId,
        overlay: leaving && snapshot.overlay === 'edit' && snapshot.editJobsiteId === id ? null : snapshot.overlay,
        toast:
          status === 'archived'
            ? 'Archived. The Drive folder stays where it is.'
            : status === 'hidden'
              ? 'Hidden from the app. The Drive folder stays where it is.'
              : 'This job is active again.',
      }))
    }
    const apply = async (allowRenew: boolean): Promise<void> => {
      const current = stateRef.current
      const job = current.jobsites.find((item) => item.id === id)
      if (!job) return
      if (!current.online) {
        dispatch({ toast: OFFLINE_STATUS_MESSAGE })
        return
      }
      const session = loadSession()
      if (!session || current.auth.status !== 'signed_in') {
        dispatch({ toast: 'Connect Google Drive before changing archive or hide. Nothing was changed.' })
        return
      }
      const drive = driveRef.current ?? new DriveClient(session.accessToken)
      driveRef.current = drive
      try {
        const result = await changeJobStatus({
          enabled: true,
          online: true,
          job,
          next,
          uploads: current.uploads,
          now: Date.now(),
          drive,
        })
        if (!result.ok) {
          dispatch({ toast: result.message })
          return
        }
        await commit(job, result.status)
      } catch (error) {
        if (error instanceof DriveAuthError && allowRenew) {
          driveRef.current = null
          const outcome = await renewRef.current('unauthorized')
          if (outcome === 'renewed') {
            await apply(false)
            return
          }
          if (outcome === 'redirecting') return
          dispatch({ toast: 'Google Drive sign-in expired. Reconnect, then try again. Nothing was changed.' })
          return
        }
        dispatch({ toast: STATUS_UNSAVED_MESSAGE })
      }
    }
    await apply(true)
  }

  const matchedJobsite = state.jobsites.find((jobsite) => jobsite.id === state.activeJobsiteId) ?? null
  const activeJobsite = matchedJobsite && isActiveJob(matchedJobsite, brand.features.archiveHide) ? matchedJobsite : null
  const editJobsite = state.jobsites.find((jobsite) => jobsite.id === state.editJobsiteId) ?? null
  const connection = connectionBanner(
    state.auth.status,
    state.auth.status === 'preview_blocked' ? previewDriveFailureDetail() : null,
  )

  const api = useMemo<AppApi>(
    () => ({
      tab: state.tab,
      setTab: (tab) => dispatch({ tab }),
      jobsites: state.jobsites,
      savedNotes: state.savedNotes,
      jobFolderId: state.jobFolderId,
      activeJobsite,
      selectionSource: state.selectionSource,
      nearby: state.nearby,
      useNearby: () => {
        if (state.nearby) selectJobsite(state.nearby.id)
      },
      tag: state.tag,
      toggleTag: (tag) => dispatch((current) => ({ tag: current.tag === tag ? null : resolveTag(tag) })),
      geo: state.geo,
      auth: state.auth,
      connection,
      online: state.online,
      uploads: state.uploads,
      reviewIds: state.reviewIds,
      previewUrls: state.previewUrls,
      overlay: state.overlay,
      assignIds: state.assignIds,
      editJobsite,
      reading: state.reading,
      syncing: state.syncing,
      driveWarning: state.driveWarning,
      driveInfo: state.driveInfo,
      toast: state.toast,
      installHint: state.installHint,
      dismissInstall: () => {
        localStorage.setItem(INSTALL_KEY, '1')
        dispatch({ installHint: false })
      },
      openJobsites: (intent) => dispatch({ overlay: 'jobsites', intent, assignIds: [] }),
      openAddJobsite: () => dispatch({ overlay: 'edit', editJobsiteId: null, editReturn: state.overlay === 'jobsites' ? 'jobsites' : null }),
      openEditJobsite: (id) => dispatch({ overlay: 'edit', editJobsiteId: id, editReturn: null }),
      openJobFolder: (id) => dispatch({ overlay: 'job-folder', jobFolderId: id }),
      closeOverlay,
      selectJobsite,
      saveJobsite,
      removeJobsite,
      beginAssign: (ids) => dispatch({ overlay: 'jobsites', assignIds: ids, intent: null }),
      takePhotos: () => {
        if (!stateRef.current.activeJobsiteId) {
          dispatch({ overlay: 'jobsites', intent: 'take' })
          return
        }
        openTakePicker()
      },
      dumpPhotos: () => openDumpPicker(),
      onTakeFiles,
      onDumpFiles,
      updatePhotos,
      sendDrafts,
      discardDrafts,
      openDraftReview,
      retry,
      retryFailed,
      clearFinished,
      openVoice: () => {
        if (!stateRef.current.activeJobsiteId) {
          dispatch({ overlay: 'jobsites', intent: 'voice' })
          return
        }
        dispatch({ overlay: 'voice', intent: null })
      },
      saveNote,
      copySavedNote,
      shareSavedNote,
      copyNoteText,
      shareNoteText,
      loadDriveJobNames: () => lookupDriveJobNames(),
      listJobDriveFiles,
      trashJobDriveFiles,
      openJobsiteDrive,
      setJobStatus,
      signIn,
      signOut,
      syncDrive: () => syncRef.current(),
    }),
    [state, activeJobsite, editJobsite, connection],
  )

  return <AppContext.Provider value={api}>{children}</AppContext.Provider>
}
