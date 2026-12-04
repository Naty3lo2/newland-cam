import { brand } from '../config/brand'
import type { Jobsite, UploadMeta } from '../types'
import { putBlob, putJobsite, putUpload } from './db'
import { sha256Hex } from './hash'
import {
  registerUploadTransport,
  shortenedUploadLimits,
  type UploadTransportDecision,
  type UploadTransportEvent,
} from './uploadTransport'

/**
 * Unique string. The production bundle scan fails if this appears under dist.
 * Keep it in this module only, and import this module only from a branch
 * guarded by `import.meta.env.VITE_APP_ENV === 'preview'`.
 */
export const FAULT_INJECTION_MARKER = 'CUB3D_PREVIEW_FAULT_INJECTION_v1'

export const STUCK_PHOTO_ID = 'preview-stuck-photo'
export const STUCK_JOBSITE_ID = 'preview-test-jobsite'
export const STUCK_JOBSITE_NAME = 'PREVIEW TEST JOBSITE'
export const TEST_PHOTO_TEXT = 'TEST PHOTO'

export const NEXT_SEND_FAULTS = [
  'none',
  'never-answer',
  'stall-after-2pct',
  'drop-after-accept',
  'expired-401',
  'offline',
] as const

export type NextSendFault = (typeof NEXT_SEND_FAULTS)[number]

const FAULT_KEY = 'cub3d-preview-next-send-fault'

export const UPLOAD_META_KEYS = [
  'id',
  'kind',
  'ingestMode',
  'status',
  'filename',
  'mimeType',
  'contentHash',
  'capturedAtLocal',
  'capturedAtIso',
  'latitude',
  'longitude',
  'gpsSource',
  'suggestionSource',
  'distanceMeters',
  'hint',
  'jobsiteId',
  'jobsiteName',
  'tag',
  'byteSize',
  'progress',
  'error',
  'driveFileId',
  'attempts',
  'retryAfter',
  'createdAt',
  'batchId',
  'keepBlob',
  'progressKnown',
  'needsDriveAuth',
] as const satisfies readonly (keyof UploadMeta)[]

type Assert<T extends true> = T
type UploadMetaKeysComplete = Assert<
  [Exclude<keyof UploadMeta, (typeof UPLOAD_META_KEYS)[number]>] extends [never] ? true : false
>
export const uploadMetaKeysComplete: UploadMetaKeysComplete = true

const CRC_TABLE = new Uint32Array(256)
for (let index = 0; index < 256; index += 1) {
  let crc = index
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  CRC_TABLE[index] = crc >>> 0
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

function adler32(data: Uint8Array): number {
  let a = 1
  let b = 0
  for (const byte of data) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

function zlibStore(data: Uint8Array): Uint8Array {
  const out: number[] = [0x78, 0x01]
  const take = data.length
  out.push(0x01, take & 0xff, (take >> 8) & 0xff)
  const nlen = (~take) & 0xffff
  out.push(nlen & 0xff, (nlen >> 8) & 0xff)
  for (const byte of data) out.push(byte)
  const sum = adler32(data)
  out.push((sum >>> 24) & 0xff, (sum >>> 16) & 0xff, (sum >>> 8) & 0xff, sum & 0xff)
  return Uint8Array.from(out)
}

/** A small PNG whose bytes include the words TEST PHOTO. */
export function testPhotoBytes(): Uint8Array {
  const width = 32
  const height = 16
  const ihdr = new Uint8Array(13)
  const view = new DataView(ihdr.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = new Uint8Array(height * (1 + width * 3))
  for (let y = 0; y < height; y += 1) {
    const row = y * (1 + width * 3)
    for (let x = 0; x < width; x += 1) {
      const pixel = row + 1 + x * 3
      raw[pixel] = 0x9a
      raw[pixel + 1] = 0x34
      raw[pixel + 2] = 0x12
    }
  }
  const text = new TextEncoder().encode(`Comment\0${TEST_PHOTO_TEXT}`)
  const parts = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk('IHDR', ihdr),
    chunk('tEXt', text),
    chunk('IDAT', zlibStore(raw)),
    chunk('IEND', new Uint8Array()),
  ]
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  const png = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    png.set(part, offset)
    offset += part.length
  }
  return png
}

export function testPhotoBlob(): Blob {
  const bytes = testPhotoBytes()
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return new Blob([buffer], { type: 'image/png' })
}

export function buildOldStuckPhoto(input: { now: number; hash: string; byteSize: number }): {
  jobsite: Jobsite
  upload: UploadMeta
} {
  const jobsite: Jobsite = {
    id: STUCK_JOBSITE_ID,
    name: STUCK_JOBSITE_NAME,
    address: 'Test only',
    latitude: null,
    longitude: null,
    driveFolderId: null,
    driveFolderName: null,
    createdAt: input.now,
    lastUsedAt: input.now,
  }
  const upload: UploadMeta = {
    id: STUCK_PHOTO_ID,
    kind: 'photo',
    ingestMode: 'dump',
    status: 'uploading',
    filename: 'test-photo.png',
    mimeType: 'image/png',
    contentHash: input.hash,
    capturedAtLocal: '2026:12:02 08:00:00',
    capturedAtIso: null,
    latitude: null,
    longitude: null,
    gpsSource: 'none',
    suggestionSource: 'selected',
    distanceMeters: null,
    hint: TEST_PHOTO_TEXT,
    jobsiteId: jobsite.id,
    jobsiteName: jobsite.name,
    tag: brand.defaultTag,
    byteSize: input.byteSize,
    progress: 0.02,
    error: null,
    driveFileId: null,
    attempts: 1,
    retryAfter: null,
    createdAt: input.now,
    batchId: 'preview-test',
    keepBlob: true,
  }
  return { jobsite, upload }
}

export type PreviewUploadStore = {
  putJobsite(jobsite: Jobsite): Promise<void>
  putUpload(upload: UploadMeta): Promise<void>
  putBlob(id: string, blob: Blob): Promise<void>
}

const phoneStore: PreviewUploadStore = { putJobsite, putUpload, putBlob }

/**
 * Writes the row the old build leaves behind: status uploading, progress 0.02,
 * a generated TEST PHOTO, and a test jobsite. Opening the app puts that row
 * back on the queue. The optional progress fields are left off, the way an
 * older phone stored it.
 */
export async function seedOldStuckPhoto(store: PreviewUploadStore = phoneStore, now = Date.now()): Promise<UploadMeta> {
  const blob = testPhotoBlob()
  const hash = await sha256Hex(blob)
  const built = buildOldStuckPhoto({ now, hash, byteSize: blob.size })
  await store.putJobsite(built.jobsite)
  await store.putBlob(built.upload.id, blob)
  await store.putUpload(built.upload)
  return built.upload
}

export function isNextSendFault(value: string): value is NextSendFault {
  return (NEXT_SEND_FAULTS as readonly string[]).includes(value)
}

export function decisionForFault(fault: NextSendFault, event: UploadTransportEvent): UploadTransportDecision {
  if (fault === 'none') return { action: 'continue' }
  if (event.phase === 'before-send') {
    if (fault === 'never-answer') return { action: 'hang' }
    if (fault === 'stall-after-2pct') return { action: 'stall' }
    if (fault === 'expired-401') return { action: 'unauthorized' }
    if (fault === 'offline') return { action: 'offline' }
    return { action: 'continue' }
  }
  if (event.phase === 'progress' && fault === 'stall-after-2pct' && event.total > 0 && event.loaded / event.total >= 0.02) {
    return { action: 'stall' }
  }
  if (event.phase === 'confirmed' && fault === 'drop-after-accept') return { action: 'drop-after-success' }
  return { action: 'continue' }
}

let armed: NextSendFault = 'none'

export function readArmedFault(): NextSendFault {
  if (armed !== 'none') return armed
  try {
    const stored = sessionStorage.getItem(FAULT_KEY) ?? 'none'
    armed = isNextSendFault(stored) ? stored : 'none'
  } catch {
    armed = 'none'
  }
  return armed
}

export function armNextSendFault(fault: NextSendFault): void {
  armed = fault
  try {
    if (fault === 'none') sessionStorage.removeItem(FAULT_KEY)
    else sessionStorage.setItem(FAULT_KEY, fault)
  } catch {
    // The in-memory choice still applies until reload.
  }
}

/** Preview panel calls this once. The send path never imports this file. */
export function registerPreviewFaults(): void {
  readArmedFault()
  shortenedUploadLimits()
  registerUploadTransport((event) => decisionForFault(readArmedFault(), event))
}

export function faultLabel(fault: NextSendFault): string {
  switch (fault) {
    case 'none':
      return 'Normal'
    case 'never-answer':
      return 'Never answer'
    case 'stall-after-2pct':
      return 'Stall after about 2%'
    case 'drop-after-accept':
      return 'Drive gets the file, then the connection drops'
    case 'expired-401':
      return 'Expired sign-in (401)'
    case 'offline':
      return 'Offline'
  }
}
