import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { brand } from '../config/brand'
import type { UploadMeta } from '../types'
import {
  STUCK_JOBSITE_NAME,
  TEST_PHOTO_TEXT,
  UPLOAD_META_KEYS,
  buildOldStuckPhoto,
  decisionForFault,
  seedOldStuckPhoto,
  testPhotoBlob,
  uploadMetaKeysComplete,
} from './faultInjection'
import { sha256Hex } from './hash'

describe('old stuck photo', () => {
  it('matches the current upload schema and leaves a test photo stuck at 2%', async () => {
    const blob = testPhotoBlob()
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(Buffer.from(bytes).includes(Buffer.from(TEST_PHOTO_TEXT))).toBe(true)
    const decoded = await sharp(Buffer.from(bytes)).metadata()
    expect(decoded.format).toBe('png')
    const hash = await sha256Hex(blob)
    const built = buildOldStuckPhoto({ now: 1_700_000_000_000, hash, byteSize: blob.size })
    expect(uploadMetaKeysComplete).toBe(true)
    const optional = new Set(['progressKnown', 'needsDriveAuth'])
    const required = UPLOAD_META_KEYS.filter((key) => !optional.has(key))
    expect(Object.keys(built.upload).sort()).toEqual([...required].sort())
    expect(built.upload.progressKnown).toBeUndefined()
    expect(built.upload.needsDriveAuth).toBeUndefined()
    const upload: UploadMeta = built.upload
    expect(upload.status).toBe('uploading')
    expect(upload.progress).toBe(0.02)
    expect(upload.kind).toBe('photo')
    expect(upload.mimeType).toBe('image/png')
    expect(upload.hint).toBe(TEST_PHOTO_TEXT)
    expect(upload.tag).toBe(brand.defaultTag)
    expect(upload.jobsiteName).toBe(STUCK_JOBSITE_NAME)
    expect(upload.contentHash).toBe(hash)
    expect(upload.byteSize).toBe(blob.size)
    expect(built.jobsite.name).toBe(STUCK_JOBSITE_NAME)
    expect(built.jobsite.id).toBe(upload.jobsiteId)
  })

  it('writes that row through the phone store', async () => {
    const saved: { upload?: UploadMeta; blob?: Blob; jobsiteName?: string } = {}
    const upload = await seedOldStuckPhoto(
      {
        async putJobsite(jobsite) {
          saved.jobsiteName = jobsite.name
        },
        async putUpload(row) {
          saved.upload = row
        },
        async putBlob(_id, blob) {
          saved.blob = blob
        },
      },
      1_700_000_000_000,
    )
    expect(saved.upload).toEqual(upload)
    expect(saved.jobsiteName).toBe(STUCK_JOBSITE_NAME)
    expect(saved.upload?.status).toBe('uploading')
    expect(saved.upload?.progress).toBe(0.02)
    const text = Buffer.from(await saved.blob!.arrayBuffer()).toString('latin1')
    expect(text).toContain(TEST_PHOTO_TEXT)
  })
})

describe('next-send faults', () => {
  it('hangs, stalls, drops after a real success, expires, or goes offline', () => {
    expect(decisionForFault('none', { phase: 'before-send', total: 100 }).action).toBe('continue')
    expect(decisionForFault('never-answer', { phase: 'before-send', total: 100 }).action).toBe('hang')
    expect(decisionForFault('stall-after-2pct', { phase: 'before-send', total: 100 }).action).toBe('stall')
    expect(decisionForFault('stall-after-2pct', { phase: 'progress', loaded: 1, total: 100 }).action).toBe('continue')
    expect(decisionForFault('stall-after-2pct', { phase: 'progress', loaded: 2, total: 100 }).action).toBe('stall')
    expect(decisionForFault('drop-after-accept', { phase: 'before-send', total: 100 }).action).toBe('continue')
    expect(decisionForFault('drop-after-accept', { phase: 'confirmed', fileId: 'file-1' }).action).toBe(
      'drop-after-success',
    )
    expect(decisionForFault('expired-401', { phase: 'before-send', total: 100 }).action).toBe('unauthorized')
    expect(decisionForFault('offline', { phase: 'before-send', total: 100 }).action).toBe('offline')
  })
})
