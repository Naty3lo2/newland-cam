import { brand } from '../config/brand'
import type { Jobsite, UploadMeta } from '../types'
import { getSetting, knownHash, rememberHash, setSetting } from './db'
import { DriveClient, destinationFolder } from './drive'
import { cleanFolderName } from './normalize'

export type UploadResult = { driveFileId: string; duplicate: boolean }

export async function sendToDrive(
  drive: DriveClient,
  item: UploadMeta,
  blob: Blob,
  jobsite: Jobsite,
  onProgress: (value: number) => void,
  onJobsiteFolder: (folderId: string, folderName: string) => Promise<void>,
): Promise<UploadResult> {
  if (!item.jobsiteId) throw new Error('Choose a jobsite before sending this.')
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
    jobsiteFolderId = await drive.ensureChild(jobsId, folderName)
    await onJobsiteFolder(jobsiteFolderId, folderName)
  }
  if (item.kind === 'photo') {
    const local = await knownHash(item.jobsiteId, item.contentHash)
    if (local) return { driveFileId: local.driveFileId ?? '', duplicate: true }
    const remote = await drive.findUploadedHash(item.contentHash, jobsiteFolderId)
    if (remote) {
      await rememberHash(item.jobsiteId, item.contentHash, remote)
      return { driveFileId: remote, duplicate: true }
    }
  }
  const parentId = await destinationFolder(drive, item, jobsiteFolderId)
  const driveFileId = await drive.upload(item, blob, parentId, jobsiteFolderId, onProgress)
  if (item.kind === 'photo') await rememberHash(item.jobsiteId, item.contentHash, driveFileId)
  return { driveFileId, duplicate: false }
}
