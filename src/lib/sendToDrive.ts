import { brand, resolveTag } from '../config/brand'
import type { Jobsite, UploadMeta } from '../types'
import { getOrCreateDeviceId, getSetting, knownHash, rememberHash, setSetting } from './db'
import { DriveClient, destinationFolder } from './drive'
import { cleanFolderName } from './normalize'
import { throwIfAborted } from './uploadTransfer'

/**
 * The marker is optional. A failure here must not change whether the file uploads.
 * While `features.archiveHide` is off, this returns immediately.
 */
async function beginUploadMarker(drive: DriveClient, folderId: string): Promise<string | null> {
  if (!brand.features.archiveHide) return null
  try {
    const deviceId = await getOrCreateDeviceId()
    await drive.setUploadingMarker(folderId, deviceId)
    return deviceId
  } catch {
    return null
  }
}

async function finishUploadMarker(drive: DriveClient, folderId: string, deviceId: string | null): Promise<void> {
  if (!deviceId) return
  try {
    await drive.clearUploadingMarker(folderId, deviceId)
  } catch {
    // The upload result stands. The marker expires on its own.
  }
}

export type UploadResult = { driveFileId: string; duplicate: boolean }

export async function sendToDrive(
  drive: DriveClient,
  item: UploadMeta,
  blob: Blob,
  jobsite: Jobsite,
  onProgress: (value: number) => void,
  onJobsiteFolder: (folderId: string, folderName: string) => Promise<void>,
  signal?: AbortSignal,
): Promise<UploadResult> {
  throwIfAborted(signal)
  const ready: UploadMeta = { ...item, tag: resolveTag(item.tag) }
  if (!ready.jobsiteId) throw new Error('Choose a jobsite before sending this.')
  const savedRoot = (await getSetting('driveRootId')) ?? null
  const rootId = await drive.ensureRoot(savedRoot)
  await setSetting('driveRootId', rootId)
  const jobsId = await drive.ensureChild(rootId, brand.jobsFolderName)
  const folderName = cleanFolderName(jobsite.driveFolderName || jobsite.name)
  let jobsiteFolderId = jobsite.driveFolderId
  if (jobsiteFolderId) {
    const existing = await drive.getFolder(jobsiteFolderId)
    if (!existing || existing.trashed) jobsiteFolderId = null
  }
  if (!jobsiteFolderId) {
    if (brand.features.archiveHide) {
      const ensured = await drive.ensureJobFolder(jobsId, folderName, jobsite.id)
      jobsiteFolderId = ensured.folderId
    } else {
      jobsiteFolderId = await drive.ensureChild(jobsId, folderName)
    }
    await onJobsiteFolder(jobsiteFolderId, folderName)
  } else if (brand.features.archiveHide) {
    await drive.stampJobFolderId(jobsiteFolderId, jobsite.id)
  }
  throwIfAborted(signal)
  const already = await drive.findUploadedUploadId(ready.id, jobsiteFolderId)
  if (already) {
    if (ready.kind === 'photo' && ready.jobsiteId) await rememberHash(ready.jobsiteId, ready.contentHash, already)
    return { driveFileId: already, duplicate: true }
  }
  if (ready.kind === 'photo') {
    const local = await knownHash(ready.jobsiteId, ready.contentHash)
    if (local) return { driveFileId: local.driveFileId ?? '', duplicate: true }
    const remote = await drive.findUploadedHash(ready.contentHash, jobsiteFolderId)
    if (remote) {
      await rememberHash(ready.jobsiteId, ready.contentHash, remote)
      return { driveFileId: remote, duplicate: true }
    }
  }
  throwIfAborted(signal)
  const parentId = await destinationFolder(drive, ready, jobsiteFolderId)
  throwIfAborted(signal)
  const deviceId = await beginUploadMarker(drive, jobsiteFolderId)
  try {
    throwIfAborted(signal)
    const driveFileId = await drive.upload(ready, blob, parentId, jobsiteFolderId, onProgress, signal)
    if (ready.kind === 'photo') await rememberHash(ready.jobsiteId, ready.contentHash, driveFileId)
    return { driveFileId, duplicate: false }
  } finally {
    await finishUploadMarker(drive, jobsiteFolderId, deviceId)
  }
}
