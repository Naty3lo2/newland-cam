import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { activeStorageKey } from '../config/environment'
import type { Jobsite, SavedNote, UploadMeta, UploadStatus } from '../types'
import { dedupKey } from './hash'
import { parseVoiceChunkKey, type VoiceChunk, type VoiceDraftRecord } from './voiceSession'

interface NewlandDB extends DBSchema {
  jobsites: {
    key: string
    value: Jobsite
  }
  uploads: {
    key: string
    value: UploadMeta
    indexes: {
      'by-status': UploadStatus
      'by-hash': string
    }
  }
  blobs: {
    key: string
    value: Blob
  }
  hashes: {
    key: string
    value: { driveFileId: string | null; createdAt: number }
  }
  settings: {
    key: string
    value: string
  }
  voiceDrafts: {
    key: string
    value: VoiceDraftRecord
  }
  voiceChunks: {
    key: string
    value: Blob
  }
  savedNotes: {
    key: string
    value: SavedNote
    indexes: { 'by-jobsite': string }
  }
}

const DB_NAME = activeStorageKey()
const DB_VERSION = 3

/** IndexedDB name for this build. Preview uses a different name than production. */
export function databaseName(): string {
  return DB_NAME
}
export const SAVED_NOTES_PER_JOB = 50
const VOICE_DRAFT_KEY = 'active'

let databasePromise: Promise<IDBPDatabase<NewlandDB>> | null = null

export function database(): Promise<IDBPDatabase<NewlandDB>> {
  if (!databasePromise) {
    databasePromise = openDB<NewlandDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('jobsites')) db.createObjectStore('jobsites', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('uploads')) {
          const uploads = db.createObjectStore('uploads', { keyPath: 'id' })
          uploads.createIndex('by-status', 'status')
          uploads.createIndex('by-hash', 'contentHash')
        }
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs')
        if (!db.objectStoreNames.contains('hashes')) db.createObjectStore('hashes')
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings')
        if (!db.objectStoreNames.contains('voiceDrafts')) db.createObjectStore('voiceDrafts')
        if (!db.objectStoreNames.contains('voiceChunks')) db.createObjectStore('voiceChunks')
        if (!db.objectStoreNames.contains('savedNotes')) {
          const notes = db.createObjectStore('savedNotes', { keyPath: 'id' })
          notes.createIndex('by-jobsite', 'jobsiteId')
        }
      },
    })
  }
  return databasePromise
}

export async function listSavedNotes(): Promise<SavedNote[]> {
  const rows = await (await database()).getAll('savedNotes')
  return rows.sort((a, b) => b.createdAt - a.createdAt)
}

export async function rememberSavedNote(note: SavedNote): Promise<void> {
  const db = await database()
  await db.put('savedNotes', note)
  const mine = (await db.getAllFromIndex('savedNotes', 'by-jobsite', note.jobsiteId)).sort(
    (a, b) => b.createdAt - a.createdAt,
  )
  await Promise.all(mine.slice(SAVED_NOTES_PER_JOB).map((extra) => db.delete('savedNotes', extra.id)))
}

export async function listJobsites(): Promise<Jobsite[]> {
  const rows = await (await database()).getAll('jobsites')
  return rows.sort((a, b) => b.lastUsedAt - a.lastUsedAt)
}

export async function putJobsite(jobsite: Jobsite): Promise<void> {
  await (await database()).put('jobsites', jobsite)
}

export async function deleteJobsite(id: string): Promise<void> {
  await (await database()).delete('jobsites', id)
}

export async function listUploads(): Promise<UploadMeta[]> {
  const rows = await (await database()).getAll('uploads')
  return rows.sort((a, b) => b.createdAt - a.createdAt)
}

export async function putUpload(upload: UploadMeta): Promise<void> {
  await (await database()).put('uploads', upload)
}

export async function deleteUpload(id: string): Promise<void> {
  const db = await database()
  await db.delete('uploads', id)
  await db.delete('blobs', id)
}

export async function putBlob(id: string, blob: Blob): Promise<void> {
  await (await database()).put('blobs', blob, id)
}

export async function getBlob(id: string): Promise<Blob | undefined> {
  return (await database()).get('blobs', id)
}

export async function deleteBlob(id: string): Promise<void> {
  await (await database()).delete('blobs', id)
}

export async function uploadsByHash(hash: string): Promise<UploadMeta[]> {
  return (await database()).getAllFromIndex('uploads', 'by-hash', hash)
}

export async function rememberHash(jobsiteId: string, hash: string, driveFileId: string | null): Promise<void> {
  await (await database()).put('hashes', { driveFileId, createdAt: Date.now() }, dedupKey(jobsiteId, hash))
}

export async function knownHash(
  jobsiteId: string,
  hash: string,
): Promise<{ driveFileId: string | null; createdAt: number } | undefined> {
  return (await database()).get('hashes', dedupKey(jobsiteId, hash))
}

export async function getSetting(key: string): Promise<string | undefined> {
  return (await database()).get('settings', key)
}

export async function setSetting(key: string, value: string): Promise<void> {
  await (await database()).put('settings', value, key)
}

const DEVICE_ID_KEY = 'deviceId'

/** Stable id for this phone, stored only on the phone. Used on the uploading marker. */
export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await getSetting(DEVICE_ID_KEY)
  if (existing && /^[A-Za-z0-9-]{8,80}$/.test(existing)) return existing
  const created = crypto.randomUUID()
  await setSetting(DEVICE_ID_KEY, created)
  return created
}

/**
 * Point this phone's saved rows at the shared job id. The old jobsite row is
 * removed. Call this only when merge replaced a local id.
 */
export async function retargetJobsiteId(fromId: string, toId: string): Promise<void> {
  if (!fromId || fromId === toId) return
  const db = await database()
  const uploads = await db.getAll('uploads')
  for (const upload of uploads) {
    if (upload.jobsiteId !== fromId) continue
    await db.put('uploads', { ...upload, jobsiteId: toId })
  }
  const notes = await db.getAll('savedNotes')
  for (const note of notes) {
    if (note.jobsiteId !== fromId) continue
    await db.put('savedNotes', { ...note, jobsiteId: toId })
  }
  const prefix = `${fromId}:`
  for (const key of await db.getAllKeys('hashes')) {
    if (typeof key !== 'string' || !key.startsWith(prefix)) continue
    const value = await db.get('hashes', key)
    if (!value) continue
    await db.put('hashes', value, `${toId}:${key.slice(prefix.length)}`)
    await db.delete('hashes', key)
  }
  const draft = await db.get('voiceDrafts', VOICE_DRAFT_KEY)
  if (draft?.jobsiteId === fromId) await db.put('voiceDrafts', { ...draft, jobsiteId: toId }, VOICE_DRAFT_KEY)
  await db.delete('jobsites', fromId)
}

export async function loadVoiceDraft(): Promise<VoiceDraftRecord | undefined> {
  return (await database()).get('voiceDrafts', VOICE_DRAFT_KEY)
}

export async function saveVoiceDraft(draft: VoiceDraftRecord): Promise<void> {
  await (await database()).put('voiceDrafts', draft, VOICE_DRAFT_KEY)
}

export async function clearVoiceDraft(): Promise<void> {
  await (await database()).delete('voiceDrafts', VOICE_DRAFT_KEY)
}

export async function putVoiceChunk(key: string, blob: Blob): Promise<void> {
  await (await database()).put('voiceChunks', blob, key)
}

export async function listVoiceChunks(draftId: string): Promise<VoiceChunk[]> {
  const db = await database()
  const keys = await db.getAllKeys('voiceChunks')
  const chunks: VoiceChunk[] = []
  for (const key of keys) {
    const parsed = parseVoiceChunkKey(String(key))
    if (!parsed || parsed.draftId !== draftId) continue
    const blob = await db.get('voiceChunks', String(key))
    if (blob) chunks.push({ segment: parsed.segment, index: parsed.index, blob })
  }
  return chunks
}

export async function clearVoiceChunks(draftId: string): Promise<void> {
  const db = await database()
  const keys = await db.getAllKeys('voiceChunks')
  const prefix = `${draftId}:`
  const tx = db.transaction('voiceChunks', 'readwrite')
  await Promise.all(
    keys.filter((key) => String(key).startsWith(prefix)).map((key) => tx.store.delete(String(key))),
  )
  await tx.done
}
