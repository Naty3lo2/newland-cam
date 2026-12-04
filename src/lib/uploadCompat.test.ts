import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { recoverInterruptedUpload } from './uploadQueue'
import type { UploadMeta } from '../types'

/**
 * Node 22 in this environment has no IndexedDB, and happy-dom does not provide
 * one either. IndexedDB stores a structured clone of the whole record and does
 * not check field names. This test checks the two facts a revert depends on:
 * the database upgrade is still the one from cdcc75d, and a record this build
 * writes can be read by walking only the fields that build knew.
 *
 * CI checks out the pull request with depth 1, so `git show cdcc75d` is not
 * available there. The upgrade text and the field list below are that commit.
 * A full checkout still compares them to git.
 */

const OLD = 'cdcc75d'
const here = dirname(fileURLToPath(import.meta.url))

/** Upgrade callback from cdcc75d, whitespace-normalized the same way as `upgradeBody`. */
const OLD_UPGRADE = `upgrade(db) { if (!db.objectStoreNames.contains('jobsites')) db.createObjectStore('jobsites', { keyPath: 'id' }) if (!db.objectStoreNames.contains('uploads')) { const uploads = db.createObjectStore('uploads', { keyPath: 'id' }) uploads.createIndex('by-status', 'status') uploads.createIndex('by-hash', 'contentHash') } if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs') if (!db.objectStoreNames.contains('hashes')) db.createObjectStore('hashes') if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings') if (!db.objectStoreNames.contains('voiceDrafts')) db.createObjectStore('voiceDrafts') if (!db.objectStoreNames.contains('voiceChunks')) db.createObjectStore('voiceChunks') if (!db.objectStoreNames.contains('savedNotes')) { const notes = db.createObjectStore('savedNotes', { keyPath: 'id' }) notes.createIndex('by-jobsite', 'jobsiteId') } }, }) }`.replace(/\s+/g, ' ').trim()

const OLD_UPLOAD_FIELDS = [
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
] as const

function previousFile(path: string): string | null {
  try {
    return execSync(`git show ${OLD}:${path}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch {
    return null
  }
}

function upgradeBody(source: string): string {
  const start = source.indexOf('upgrade(db)')
  const end = source.indexOf('return databasePromise', start)
  return source.slice(start, end).replace(/\s+/g, ' ').trim()
}

function uploadFields(source: string): string[] {
  const start = source.indexOf('export type UploadMeta = {')
  const end = source.indexOf('\n}', start)
  const body = source.slice(start, end)
  return [...body.matchAll(/^\s+([A-Za-z0-9]+)\??:/gm)].map((match) => match[1] ?? '').filter(Boolean)
}

function readLikePreviousBuild(row: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const legacy: Record<string, unknown> = {}
  for (const field of fields) legacy[field] = row[field]
  return legacy
}

describe('previous build can still read this queue', () => {
  it('keeps IndexedDB at version 3 with the same upgrade as cdcc75d', () => {
    const current = readFileSync(join(here, 'db.ts'), 'utf8')
    const environment = readFileSync(join(here, '../config/environment.ts'), 'utf8')
    const previous = previousFile('src/lib/db.ts')
    expect(current).toContain('const DB_VERSION = 3')
    expect(current).not.toMatch(/DB_VERSION = [4-9]/)
    expect(upgradeBody(current)).toBe(OLD_UPGRADE)
    if (previous) {
      expect(previous).toContain('const DB_VERSION = 3')
      expect(upgradeBody(previous)).toBe(OLD_UPGRADE)
    }
    expect(current).toContain('const DB_NAME = activeStorageKey()')
    expect(environment).toContain("if (import.meta.env.VITE_APP_ENV !== 'preview') return brand.storageKey")
  })

  it('lets the previous field list read a row this build stored', () => {
    const previousTypes = previousFile('src/types.ts')
    const fields = previousTypes ? uploadFields(previousTypes) : [...OLD_UPLOAD_FIELDS]
    expect(fields).toEqual([...OLD_UPLOAD_FIELDS])

    const fresh: UploadMeta = {
      id: 'photo-new',
      kind: 'photo',
      ingestMode: 'capture',
      status: 'cancelled',
      filename: '20240615-083045_abcdef12.jpg',
      mimeType: 'image/jpeg',
      contentHash: 'aa'.repeat(32),
      capturedAtLocal: '2024:06:15 08:30:45',
      capturedAtIso: '2024-06-15T14:30:45.000Z',
      latitude: 1,
      longitude: 2,
      gpsSource: 'exif',
      suggestionSource: 'selected',
      distanceMeters: null,
      hint: 'Taken for the jobsite on the camera screen.',
      jobsiteId: 'job-1',
      jobsiteName: 'Example job',
      tag: 'Before',
      byteSize: 4,
      progress: 0,
      error: 'Cancelled. The photo stays on this phone.',
      driveFileId: null,
      attempts: 1,
      retryAfter: null,
      createdAt: 10,
      batchId: 'batch',
      keepBlob: true,
      progressKnown: false,
      needsDriveAuth: false,
    }
    const stored = structuredClone(fresh) as UploadMeta
    const legacy = readLikePreviousBuild(stored, fields)
    expect(legacy.id).toBe('photo-new')
    expect(legacy.status).toBe('cancelled')
    expect(legacy.tag).toBe('Before')
    expect(legacy.jobsiteId).toBe('job-1')
    expect(legacy.contentHash).toBe(fresh.contentHash)
    expect(legacy.capturedAtLocal).toBe(fresh.capturedAtLocal)
    expect(legacy.latitude).toBe(1)
    expect(legacy.attempts).toBe(1)
    expect(legacy.keepBlob).toBe(true)
    expect(stored.progressKnown).toBe(false)

    const stuck = structuredClone({
      ...fresh,
      id: 'photo-stuck',
      status: 'uploading' as const,
      progress: 0.02,
      attempts: 0,
      error: null,
    })
    delete stuck.progressKnown
    delete stuck.needsDriveAuth
    const bytes = structuredClone(new Uint8Array([4, 5, 6]))
    const recovered = recoverInterruptedUpload(stuck, new Set())
    expect(recovered.status).toBe('queued')
    expect(recovered.progress).toBe(0)
    expect(recovered.attempts).toBe(1)
    expect(recovered.tag).toBe('Before')
    expect(recovered.jobsiteId).toBe('job-1')
    expect(bytes).toEqual(new Uint8Array([4, 5, 6]))
    const oldRead = readLikePreviousBuild(structuredClone(recovered), fields)
    expect(oldRead.status).toBe('queued')
    expect(oldRead.filename).toBe(fresh.filename)
    expect(oldRead).not.toHaveProperty('progressKnown')
  })
})
