import { brand } from '../config/brand'
import { previewDriveBlockMessage } from '../config/environment'
import { companyDriveRoot } from './env'
import { consultUploadTransport } from './uploadTransport'
import {
  DRIVE_APP_VERSION,
  DRIVE_CREATED_BY,
  DRIVE_FOLDER_MIME,
  driveFileMetadata,
  hasLegacyNewlandProof,
  isNewlandCreatedFile,
  metadataWithoutModifiedTime,
  pickRootFolder,
  tagForFolder,
} from './driveMeta'
import {
  JOB_ID_KEY,
  JOB_STATUS_KEY,
  UPLOADING_AT_KEY,
  UPLOADING_DEVICE_KEY,
  isJobStatus,
  isMarkerFresh,
  parseFolderMeta,
  parseJobId,
  type JobStatus,
  type ParsedFolderMeta,
  type StampJobIdResult,
  type UploadMarker,
} from './jobFolderMeta'
import { DriveAuthError, DriveRequestError, NetworkError } from './queuePolicy'
import {
  chooseExistingFolder,
  cleanFolderName,
  defaultTagReplacesUncategorized,
  driveNameSearchToken,
  escapeDriveQuery,
  normalizeName,
  planUntaggedFolderRename,
} from './normalize'
import type { UploadMeta } from '../types'

const FOLDER_MIME = DRIVE_FOLDER_MIME
const FILES = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

export type DriveFolder = {
  id: string
  name: string
  trashed?: boolean
  mimeType?: string
  appProperties?: Record<string, string>
}

export type JobFolderRead = { ok: true; meta: ParsedFolderMeta } | { ok: false; reason: 'unknown' }

export type MarkerWriteResult =
  | { ok: true; marker: UploadMarker | null }
  | { ok: false; reason: 'unknown' }

export type DriveListedFile = {
  id: string
  name: string
  mimeType: string
  folderName: string
  /** False for company files and for legacy uploads we could not re-stamp. */
  createdByApp: boolean
}

/** Result of looking for a direct Uncategorized child. Never merges or trashes. */
export type LegacyUntaggedMigration =
  | { status: 'skipped' | 'unchanged' }
  | { status: 'renamed'; folderId: string; name: string }
  | { status: 'kept-legacy'; folderId: string }

type DriveFile = DriveFolder & { parents?: string[]; appProperties?: Record<string, string> }

export class DriveClient {
  readonly warning: { current: string | null } = { current: null }
  private readonly folderCache = new Map<string, string>()
  private readonly accessToken: string

  constructor(accessToken: string) {
    const blocked = previewDriveBlockMessage()
    if (blocked) throw new Error(blocked)
    this.accessToken = accessToken
  }

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    let response: Response
    try {
      response = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          ...(init.headers ?? {}),
        },
      })
    } catch {
      throw new NetworkError()
    }
    if (response.status === 401) throw new DriveAuthError()
    return response
  }

  private async requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await this.request(url, init)
    if (!response.ok) throw new DriveRequestError(response.status, await response.text())
    return (await response.json()) as T
  }

  /**
   * Patch private appProperties. Drive merges the keys in this body.
   * A null value clears that key. Other keys on the folder stay.
   */
  private async patchAppProperties(id: string, appProperties: Record<string, string | null>): Promise<void> {
    await this.requestJson(`${FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,appProperties`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appProperties }),
    })
  }

  /** Rename a folder this app created. `drive.file` can update those; full drive can too. */
  async renameFolder(id: string, name: string): Promise<string> {
    const cleaned = cleanFolderName(name)
    if (!cleaned) throw new Error('That folder name is empty.')
    const updated = await this.requestJson<DriveFolder>(
      `${FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,name`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleaned }),
      },
    )
    return updated.name
  }

  /** webViewLink for a folder, used by Open in Drive. */
  async folderWebLink(id: string): Promise<string | null> {
    const url = `${FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,webViewLink,trashed`
    const response = await this.request(url)
    if (response.status === 404) return null
    if (!response.ok) throw new DriveRequestError(response.status, await response.text())
    const body = (await response.json()) as { webViewLink?: string; trashed?: boolean }
    if (body.trashed) return null
    return body.webViewLink ?? null
  }

  async getFolder(id: string): Promise<DriveFolder | null> {
    const url = `${FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,name,trashed,mimeType`
    const response = await this.request(url)
    if (response.status === 404) return null
    if (!response.ok) throw new DriveRequestError(response.status, await response.text())
    return (await response.json()) as DriveFolder
  }

  /**
   * Read a job folder's private appProperties. A failed or incomplete read is
   * unknown: callers must not guess, and must not write over data they could
   * not see. Sign-in expiry still throws so the app can renew.
   */
  async readJobFolder(id: string): Promise<JobFolderRead> {
    try {
      const url = `${FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,mimeType,trashed,appProperties`
      const response = await this.request(url)
      if (!response.ok) return { ok: false, reason: 'unknown' }
      const body = (await response.json()) as {
        id?: string
        mimeType?: string
        trashed?: boolean
        appProperties?: Record<string, string> | null
      }
      if (!body.id || body.mimeType !== FOLDER_MIME || body.trashed) return { ok: false, reason: 'unknown' }
      return { ok: true, meta: parseFolderMeta(body.appProperties) }
    } catch (error) {
      if (error instanceof DriveAuthError) throw error
      return { ok: false, reason: 'unknown' }
    }
  }

  /**
   * Write a job id only when the folder does not already have one.
   *
   * Two phones can both read "missing" and both write. Drive keeps whichever
   * write landed last. This re-reads after the write and returns the id that
   * is stored, including when that id belongs to the other phone. A failed
   * read does not write.
   */
  async stampJobFolderId(folderId: string, proposedId: string): Promise<StampJobIdResult> {
    const proposed = parseJobId({ [JOB_ID_KEY]: proposedId })
    if (!proposed) return { ok: false, reason: 'unknown' }
    const read = await this.readJobFolder(folderId)
    if (!read.ok) return { ok: false, reason: 'unknown' }
    if (read.meta.jobId) return { ok: true, jobId: read.meta.jobId, outcome: 'existing' }
    try {
      await this.patchAppProperties(folderId, { [JOB_ID_KEY]: proposed })
    } catch (error) {
      if (error instanceof DriveAuthError) throw error
      return { ok: false, reason: 'unknown' }
    }
    const after = await this.readJobFolder(folderId)
    if (!after.ok || !after.meta.jobId) return { ok: false, reason: 'unknown' }
    return {
      ok: true,
      jobId: after.meta.jobId,
      outcome: after.meta.jobId === proposed ? 'stamped' : 'adopted',
    }
  }

  /**
   * Find or create a job folder, then stamp a job id. The folder id is
   * returned even when the stamp could not be confirmed.
   */
  async ensureJobFolder(
    parentId: string,
    name: string,
    proposedJobId: string,
  ): Promise<{ folderId: string; stamp: StampJobIdResult }> {
    const folderId = await this.ensureChild(parentId, name)
    const stamp = await this.stampJobFolderId(folderId, proposedJobId)
    return { folderId, stamp }
  }

  async readJobStatus(folderId: string): Promise<JobStatus | 'unknown'> {
    const read = await this.readJobFolder(folderId)
    if (!read.ok) return 'unknown'
    return read.meta.status
  }

  /** Write status only. Archived and hidden stay different values. Does not move the folder. */
  async writeJobStatus(folderId: string, status: JobStatus): Promise<JobStatus | 'unknown'> {
    if (!isJobStatus(status)) return 'unknown'
    const read = await this.readJobFolder(folderId)
    if (!read.ok) return 'unknown'
    try {
      await this.patchAppProperties(folderId, { [JOB_STATUS_KEY]: status })
    } catch (error) {
      if (error instanceof DriveAuthError) throw error
      return 'unknown'
    }
    const after = await this.readJobFolder(folderId)
    if (!after.ok) return 'unknown'
    return after.meta.status
  }

  /**
   * Mark this device as uploading. A fresh marker from another device is left
   * in place so this phone does not hide that upload.
   */
  async setUploadingMarker(folderId: string, deviceId: string, now = Date.now()): Promise<MarkerWriteResult> {
    const read = await this.readJobFolder(folderId)
    if (!read.ok) return { ok: false, reason: 'unknown' }
    const current = read.meta.marker
    if (current?.deviceId && current.deviceId !== deviceId && isMarkerFresh(current.atMs, now)) {
      return { ok: true, marker: current }
    }
    try {
      await this.patchAppProperties(folderId, {
        [UPLOADING_AT_KEY]: new Date(now).toISOString(),
        [UPLOADING_DEVICE_KEY]: deviceId,
      })
    } catch (error) {
      if (error instanceof DriveAuthError) throw error
      return { ok: false, reason: 'unknown' }
    }
    const after = await this.readJobFolder(folderId)
    if (!after.ok) return { ok: false, reason: 'unknown' }
    return { ok: true, marker: after.meta.marker }
  }

  /** Clear the marker only when it still belongs to this device. */
  async clearUploadingMarker(folderId: string, deviceId: string): Promise<MarkerWriteResult> {
    const read = await this.readJobFolder(folderId)
    if (!read.ok) return { ok: false, reason: 'unknown' }
    if (!read.meta.marker || read.meta.marker.deviceId !== deviceId) return { ok: true, marker: read.meta.marker }
    try {
      await this.patchAppProperties(folderId, {
        [UPLOADING_AT_KEY]: null,
        [UPLOADING_DEVICE_KEY]: null,
      })
    } catch (error) {
      if (error instanceof DriveAuthError) throw error
      return { ok: false, reason: 'unknown' }
    }
    const after = await this.readJobFolder(folderId)
    if (!after.ok) return { ok: false, reason: 'unknown' }
    return { ok: true, marker: after.meta.marker }
  }

  private async listFiles(query: string): Promise<DriveFile[]> {
    const files: DriveFile[] = []
    let pageToken = ''
    for (let page = 0; page < 20; page += 1) {
      const url = new URL(FILES)
      url.searchParams.set('q', query)
      url.searchParams.set('spaces', 'drive')
      url.searchParams.set('pageSize', '200')
      url.searchParams.set('fields', 'nextPageToken,files(id,name,parents,trashed,mimeType,appProperties)')
      url.searchParams.set('supportsAllDrives', 'true')
      url.searchParams.set('includeItemsFromAllDrives', 'true')
      if (pageToken) url.searchParams.set('pageToken', pageToken)
      const data = await this.requestJson<{ nextPageToken?: string; files?: DriveFile[] }>(url.toString())
      files.push(...(data.files ?? []))
      if (!data.nextPageToken) break
      pageToken = data.nextPageToken
    }
    return files.filter((file) => !file.trashed)
  }

  async listChildFolders(parentId: string): Promise<DriveFolder[]> {
    const query = [
      `mimeType='${FOLDER_MIME}'`,
      'trashed=false',
      `'${escapeDriveQuery(parentId)}' in parents`,
    ].join(' and ')
    const files = await this.listFiles(query)
    return files.map((file) => ({
      id: file.id,
      name: file.name,
      mimeType: file.mimeType,
      appProperties: file.appProperties,
    }))
  }

  async findRootFolders(): Promise<DriveFolder[]> {
    const rootName = companyDriveRoot()
    const token = driveNameSearchToken(rootName)
    const query = [
      `mimeType='${FOLDER_MIME}'`,
      'trashed=false',
      `name contains '${escapeDriveQuery(token)}'`,
    ].join(' and ')
    const files = await this.listFiles(query)
    return files
      .filter((file) => normalizeName(file.name) === normalizeName(rootName))
      .map((file) => ({ id: file.id, name: file.name }))
  }

  async createFolder(parentId: string, name: string): Promise<string> {
    const cleaned = cleanFolderName(name)
    if (!cleaned) throw new Error('That folder name is empty.')
    const created = await this.requestJson<DriveFolder>(`${FILES}?supportsAllDrives=true&fields=id,name`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cleaned,
        mimeType: FOLDER_MIME,
        parents: [parentId],
      }),
    })
    return created.id
  }

  /**
   * Reuse a folder with the same normalized name. Create one only after a
   * successful listing shows it is missing. A failed listing throws.
   */
  async ensureChild(parentId: string, name: string): Promise<string> {
    const cleaned = cleanFolderName(name)
    const cacheKey = `${parentId}::${normalizeName(cleaned)}`
    const cached = this.folderCache.get(cacheKey)
    if (cached) return cached
    const children = await this.listChildFolders(parentId)
    for (const child of children) {
      this.folderCache.set(`${parentId}::${normalizeName(child.name)}`, child.id)
    }
    const existing = chooseExistingFolder(children, cleaned)
    if (existing) return existing.id
    const created = await this.createFolder(parentId, cleaned)
    this.folderCache.set(cacheKey, created)
    return created
  }

  /** Read-only lookup used by Sync. Does not create folders. */
  async inspectJobs(): Promise<{ folders: DriveFolder[]; warning: string | null; info: string | null }> {
    const matches = await this.findRootFolders()
    const rootName = companyDriveRoot()
    if (matches.length === 0) {
      return {
        folders: [],
        warning: null,
        info: `No “${rootName}” folder in this Drive yet. The first upload creates it.`,
      }
    }
    const candidates: { id: string; name: string; hasJobs: boolean; children: DriveFolder[] }[] = []
    for (const match of matches) {
      const children = await this.listChildFolders(match.id)
      candidates.push({
        id: match.id,
        name: match.name,
        hasJobs: children.some((child) => normalizeName(child.name) === normalizeName(brand.jobsFolderName)),
        children,
      })
    }
    const picked = pickRootFolder(candidates, rootName)
    if (!picked) return { folders: [], warning: null, info: null }
    const chosen = candidates.find((candidate) => candidate.id === picked.id)
    const jobs = chosen?.children.find((child) => normalizeName(child.name) === normalizeName(brand.jobsFolderName))
    if (!jobs) {
      return {
        folders: [],
        warning: picked.warning,
        info: `No ${brand.jobsFolderName} folder yet. The first upload creates it.`,
      }
    }
    return { folders: await this.listChildFolders(jobs.id), warning: picked.warning, info: null }
  }

  /**
   * Rename a direct child folder named Uncategorized to `brand.defaultTag`
   * when that default is a different name and the new folder is not already there.
   * Does not merge, move, or trash. A failed rename leaves the old folder in
   * place. Callers must keep writing there and must not create the new folder.
   * Folders nested inside another tag folder are not considered.
   */
  async migrateLegacyUntaggedFolder(
    parentId: string,
    knownChildren?: readonly { id: string; name: string; mimeType?: string }[],
  ): Promise<LegacyUntaggedMigration> {
    if (!defaultTagReplacesUncategorized(brand.defaultTag)) return { status: 'skipped' }
    const folders = knownChildren
      ? knownChildren.filter((child) => child.mimeType === FOLDER_MIME)
      : await this.listChildFolders(parentId)
    const plan = planUntaggedFolderRename(folders, brand.defaultTag)
    if (plan.action !== 'rename') return { status: 'unchanged' }
    const current = folders.find((folder) => folder.id === plan.folderId)
    try {
      const name = await this.renameFolder(plan.folderId, brand.defaultTag)
      if (normalizeName(name) !== normalizeName(brand.defaultTag)) {
        return { status: 'kept-legacy', folderId: plan.folderId }
      }
      const remember = (folderName: string) => {
        const cleaned = cleanFolderName(folderName)
        if (!cleaned) return
        this.folderCache.set(`${parentId}::${normalizeName(cleaned)}`, plan.folderId)
      }
      if (current) remember(current.name)
      remember(name)
      return { status: 'renamed', folderId: plan.folderId, name }
    } catch (error) {
      if (error instanceof DriveAuthError) throw error
      return { status: 'kept-legacy', folderId: plan.folderId }
    }
  }

  /** Files sitting in a job folder and one level of subfolders (tags, Jobsite Notes). */
  async listJobFiles(jobsiteFolderId: string): Promise<DriveListedFile[]> {
    const children = await this.listFiles(
      ['trashed=false', `'${escapeDriveQuery(jobsiteFolderId)}' in parents`].join(' and '),
    )
    const migration = await this.migrateLegacyUntaggedFolder(jobsiteFolderId, children)
    const listed: DriveListedFile[] = []
    for (const child of children) {
      if (child.mimeType === FOLDER_MIME) {
        const nested = await this.listFiles(
          ['trashed=false', `'${escapeDriveQuery(child.id)}' in parents`].join(' and '),
        )
        const folderName =
          migration.status === 'renamed' && child.id === migration.folderId ? migration.name : child.name
        for (const file of nested) {
          if (file.mimeType === FOLDER_MIME) continue
          listed.push({
            id: file.id,
            name: file.name,
            mimeType: file.mimeType || 'application/octet-stream',
            folderName,
            createdByApp: await this.ownFile(file),
          })
        }
        continue
      }
      listed.push({
        id: child.id,
        name: child.name,
        mimeType: child.mimeType || 'application/octet-stream',
        folderName: '',
        createdByApp: await this.ownFile(child),
      })
    }
    return listed.sort((a, b) => a.name.localeCompare(b.name))
  }

  /**
   * Add createdBy to an older file only when its private appProperties already
   * prove this OAuth app uploaded it. A failed stamp leaves the file read-only.
   */
  private async ownFile(file: DriveFile): Promise<boolean> {
    if (isNewlandCreatedFile(file)) return true
    if (!hasLegacyNewlandProof(file)) return false
    try {
      await this.requestJson(`${FILES}/${encodeURIComponent(file.id)}?supportsAllDrives=true&fields=id,appProperties`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appProperties: {
            createdBy: DRIVE_CREATED_BY,
            appVersion: DRIVE_APP_VERSION,
          },
        }),
      })
      return true
    } catch {
      return false
    }
  }

  /**
   * Move one file to Drive trash. Refuses unless a fresh metadata read shows
   * this app's createdBy stamp. Folders are never trashed. A failed metadata
   * read does not trash the file.
   */
  async trashFile(id: string): Promise<void> {
    let meta: { id?: string; mimeType?: string; parents?: string[]; appProperties?: Record<string, string> }
    try {
      meta = await this.requestJson(
        `${FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,mimeType,parents,appProperties`,
      )
    } catch {
      throw new Error('Could not verify this file, so it was not trashed.')
    }
    if (!meta.id || !meta.mimeType || !Array.isArray(meta.parents)) {
      throw new Error('Could not verify this file, so it was not trashed.')
    }
    if (meta.mimeType === FOLDER_MIME) {
      throw new Error('Folders are not deleted from the app.')
    }
    if (!isNewlandCreatedFile(meta)) {
      throw new Error('This file was not created by Newland Cam. It was not trashed.')
    }
    await this.requestJson(`${FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,trashed`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    })
  }

  async ensureRoot(savedRootId: string | null): Promise<string> {
    if (savedRootId) {
      const saved = await this.getFolder(savedRootId)
      if (saved && !saved.trashed && saved.mimeType === FOLDER_MIME) return saved.id
    }
    const matches = await this.findRootFolders()
    if (matches.length === 0) return this.createFolder('root', companyDriveRoot())
    const candidates = []
    for (const match of matches) {
      const children = await this.listChildFolders(match.id)
      candidates.push({
        id: match.id,
        name: match.name,
        hasJobs: children.some((child) => normalizeName(child.name) === normalizeName(brand.jobsFolderName)),
      })
    }
    const picked = pickRootFolder(candidates, companyDriveRoot())
    if (!picked) return this.createFolder('root', companyDriveRoot())
    this.warning.current = picked.warning
    return picked.id
  }

  async findUploadedHash(hash: string, jobsiteFolderId: string): Promise<string | null> {
    const query = [
      'trashed=false',
      `appProperties has { key='contentHash' and value='${escapeDriveQuery(hash)}' }`,
      `appProperties has { key='jobsiteFolderId' and value='${escapeDriveQuery(jobsiteFolderId)}' }`,
    ].join(' and ')
    try {
      const files = await this.listFiles(query)
      return files[0]?.id ?? null
    } catch (error) {
      if (!(error instanceof DriveRequestError) || error.status !== 400) throw error
      const broad = await this.listFiles(
        `trashed=false and appProperties has { key='contentHash' and value='${escapeDriveQuery(hash)}' }`,
      )
      const match = broad.find((file) => file.appProperties?.jobsiteFolderId === jobsiteFolderId)
      return match?.id ?? null
    }
  }

  async upload(item: UploadMeta, blob: Blob, parentId: string, jobsiteFolderId: string, onProgress: (value: number) => void): Promise<string> {
    const metadata = driveFileMetadata(item, [parentId], jobsiteFolderId)
    try {
      return await this.uploadWithMetadata(metadata, blob, onProgress)
    } catch (error) {
      if (error instanceof DriveRequestError && error.status === 400 && metadata.modifiedTime) {
        return this.uploadWithMetadata(metadataWithoutModifiedTime(metadata), blob, onProgress)
      }
      throw error
    }
  }

  private async uploadWithMetadata(
    metadata: Record<string, unknown>,
    blob: Blob,
    onProgress: (value: number) => void,
  ): Promise<string> {
    if (import.meta.env.VITE_APP_ENV === 'preview') {
      const before = consultUploadTransport({ phase: 'before-send', total: blob.size })
      if (before.action === 'hang') return new Promise(() => undefined)
      if (before.action === 'stall') {
        onProgress(0.02)
        return new Promise(() => undefined)
      }
      if (before.action === 'unauthorized') throw new DriveAuthError()
      if (before.action === 'offline') throw new NetworkError()
    }
    const session = await this.request(
      `${UPLOAD}?uploadType=resumable&supportsAllDrives=true&fields=id`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': blob.type || 'application/octet-stream',
          'X-Upload-Content-Length': String(blob.size),
        },
        body: JSON.stringify(metadata),
      },
    )
    if (session.ok) {
      const location = session.headers.get('Location')
      if (location) return this.putBlob(location, blob, onProgress)
    } else if (session.status === 401) {
      throw new DriveAuthError()
    } else if (session.status !== 400) {
      throw new DriveRequestError(session.status, await session.text())
    }
    return this.multipart(metadata, blob, onProgress)
  }

  private putBlob(url: string, blob: Blob, onProgress: (value: number) => void): Promise<string> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('PUT', url)
      xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream')
      xhr.setRequestHeader('Content-Range', `bytes 0-${Math.max(0, blob.size - 1)}/${blob.size}`)
      xhr.setRequestHeader('Authorization', `Bearer ${this.accessToken}`)
      let freeze = false
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || event.total <= 0) return
        if (import.meta.env.VITE_APP_ENV === 'preview') {
          const mid = consultUploadTransport({ phase: 'progress', loaded: event.loaded, total: event.total })
          if (mid.action === 'stall') {
            freeze = true
            onProgress(0.02)
            xhr.abort()
            return
          }
        }
        onProgress(event.loaded / event.total)
      }
      xhr.onload = () => {
        if (xhr.status === 401) {
          reject(new DriveAuthError())
          return
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const body = JSON.parse(xhr.responseText) as { id?: string }
            if (!body.id) {
              reject(new DriveRequestError(xhr.status, 'Drive did not return a file id.'))
              return
            }
            if (import.meta.env.VITE_APP_ENV === 'preview') {
              const confirmed = consultUploadTransport({ phase: 'confirmed', fileId: body.id })
              if (confirmed.action === 'drop-after-success') {
                reject(new NetworkError('The connection dropped after Drive received the file.'))
                return
              }
            }
            onProgress(1)
            resolve(body.id)
          } catch {
            reject(new DriveRequestError(xhr.status, xhr.responseText))
          }
          return
        }
        reject(new DriveRequestError(xhr.status, xhr.responseText))
      }
      xhr.onerror = () => reject(new NetworkError())
      xhr.onabort = () => {
        if (freeze) return
        reject(new NetworkError())
      }
      xhr.send(blob)
    })
  }

  private multipart(metadata: Record<string, unknown>, blob: Blob, onProgress: (value: number) => void): Promise<string> {
    const boundary = `newland_${crypto.randomUUID()}`
    const head =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`
    const tail = `\r\n--${boundary}--`
    const body = new Blob([head, blob, tail])
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${UPLOAD}?uploadType=multipart&supportsAllDrives=true&fields=id`)
      xhr.setRequestHeader('Authorization', `Bearer ${this.accessToken}`)
      xhr.setRequestHeader('Content-Type', `multipart/related; boundary=${boundary}`)
      let freeze = false
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || event.total <= 0) return
        if (import.meta.env.VITE_APP_ENV === 'preview') {
          const mid = consultUploadTransport({ phase: 'progress', loaded: event.loaded, total: event.total })
          if (mid.action === 'stall') {
            freeze = true
            onProgress(0.02)
            xhr.abort()
            return
          }
        }
        onProgress(event.loaded / event.total)
      }
      xhr.onload = () => {
        if (xhr.status === 401) {
          reject(new DriveAuthError())
          return
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as { id?: string }
            if (!parsed.id) {
              reject(new DriveRequestError(xhr.status, xhr.responseText))
              return
            }
            if (import.meta.env.VITE_APP_ENV === 'preview') {
              const confirmed = consultUploadTransport({ phase: 'confirmed', fileId: parsed.id })
              if (confirmed.action === 'drop-after-success') {
                reject(new NetworkError('The connection dropped after Drive received the file.'))
                return
              }
            }
            onProgress(1)
            resolve(parsed.id)
          } catch {
            reject(new DriveRequestError(xhr.status, xhr.responseText))
          }
          return
        }
        reject(new DriveRequestError(xhr.status, xhr.responseText))
      }
      xhr.onerror = () => reject(new NetworkError())
      xhr.onabort = () => {
        if (freeze) return
        reject(new NetworkError())
      }
      xhr.send(body)
    })
  }
}

/**
 * Files are created private. This app never calls the permissions endpoint
 * and never sets a link-sharing role.
 */
export async function destinationFolder(
  drive: DriveClient,
  item: UploadMeta,
  jobsiteFolderId: string,
): Promise<string> {
  const migration = await drive.migrateLegacyUntaggedFolder(jobsiteFolderId)
  if (item.kind === 'note') return drive.ensureChild(jobsiteFolderId, brand.notesFolderName)
  const folderName = tagForFolder(item.tag)
  const writingToDefault = normalizeName(folderName) === normalizeName(brand.defaultTag)
  if (writingToDefault && (migration.status === 'renamed' || migration.status === 'kept-legacy')) {
    return migration.folderId
  }
  return drive.ensureChild(jobsiteFolderId, folderName)
}
