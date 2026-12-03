import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveTag } from '../config/brand'
import { isEmailAllowed, parseAllowlist } from './allowlist'
import { connectionBanner } from './connection'
import { photoFolderNames, noteFolderNames, pickRootFolder, driveFileMetadata, tagForFolder } from './driveMeta'
import { readPhotoClock } from './exif'
import { buildPhotoFilename, exifLocalToIso, stampFromExifLocal } from './filename'
import { queueSummary, uploadStatusLabel } from './format'
import { haversineMeters, nearestJobsite } from './geo'
import { dedupKey, sha256Hex } from './hash'
import { photoGpsForIngest } from './ingest'
import { mergeDriveJobsites } from './mergeJobsites'
import { chooseExistingFolder, cleanFolderName, driveNameSearchToken, normalizeName } from './normalize'
import { GITHUB_PAGES_REDIRECT_URI, LOCAL_REDIRECT_URI, hasDriveScope, isTokenFresh, oauthRedirectUri, parseOAuthHash } from './oauth'
import { DriveAuthError, DriveRequestError, NetworkError, classifyUploadError } from './queuePolicy'
import { suggestJobsiteForPhoto } from './suggest'
import type { Jobsite, UploadMeta } from '../types'

function site(partial: Partial<Jobsite> & Pick<Jobsite, 'id' | 'name'>): Jobsite {
  return {
    address: '',
    latitude: null,
    longitude: null,
    driveFolderId: null,
    driveFolderName: null,
    createdAt: 1,
    lastUsedAt: 1,
    ...partial,
  }
}

function meta(partial: Partial<UploadMeta> = {}): UploadMeta {
  return {
    id: '1',
    kind: 'photo',
    ingestMode: 'dump',
    status: 'queued',
    filename: '20240615-083045_abcdef12.jpg',
    mimeType: 'image/jpeg',
    contentHash: 'a'.repeat(64),
    capturedAtLocal: '2024:06:15 08:30:45',
    capturedAtIso: null,
    latitude: 10.5,
    longitude: 20.25,
    gpsSource: 'exif',
    suggestionSource: 'exif',
    distanceMeters: 12,
    hint: '',
    jobsiteId: 'site-1',
    jobsiteName: 'River Warehouse',
    tag: 'Before',
    byteSize: 10,
    progress: 0,
    error: null,
    driveFileId: null,
    attempts: 0,
    retryAfter: null,
    createdAt: 1,
    batchId: 'b',
    keepBlob: true,
    ...partial,
  }
}

describe('folder names', () => {
  it('normalizes case, spaces, and dash variants', () => {
    expect(normalizeName('  San Marcos – Lab  ')).toBe(normalizeName('san marcos - lab'))
    expect(normalizeName('Before')).toBe('before')
  })

  it('reuses an existing folder instead of planning a duplicate', () => {
    const folders = [
      { id: '1', name: 'uncategorized' },
      { id: '2', name: 'Before' },
    ]
    expect(chooseExistingFolder(folders, 'Uncategorized')?.id).toBe('1')
    expect(chooseExistingFolder(folders, 'Progress')).toBeNull()
  })

  it('prefers the exact name when several folders normalize together', () => {
    const folders = [
      { id: '1', name: 'jobsite notes' },
      { id: '2', name: 'Jobsite Notes' },
    ]
    expect(chooseExistingFolder(folders, 'Jobsite Notes')?.id).toBe('2')
  })

  it('strips slashes from folder names', () => {
    expect(cleanFolderName(' A / B \n C ')).toBe('A B C')
  })

  it('searches Drive with the distinctive company word', () => {
    expect(driveNameSearchToken('Newland General Construction')).toBe('Newland')
  })

  it('builds the Drive path from root, Jobs, jobsite, and tag', () => {
    expect(photoFolderNames('Newland General Construction', 'Jobs', 'River Warehouse', 'Before')).toEqual([
      'Newland General Construction',
      'Jobs',
      'River Warehouse',
      'Before',
    ])
    expect(noteFolderNames('Newland General Construction', 'Jobs', 'River Warehouse', 'Jobsite Notes')).toEqual([
      'Newland General Construction',
      'Jobs',
      'River Warehouse',
      'Jobsite Notes',
    ])
  })

  it('picks the root folder that already contains Jobs', () => {
    const picked = pickRootFolder(
      [
        { id: 'a', name: 'Newland General Construction', hasJobs: false },
        { id: 'b', name: 'Newland General Construction', hasJobs: true },
      ],
      'Newland General Construction',
    )
    expect(picked?.id).toBe('b')
    expect(picked?.warning).toMatch(/already contains/)
  })
})

describe('jobsite gps', () => {
  const yard = site({ id: 'yard', name: 'River Warehouse', latitude: 10, longitude: 20, lastUsedAt: 5 })
  const other = site({ id: 'other', name: 'North Shop', latitude: 11, longitude: 21, lastUsedAt: 9 })

  it('measures a short distance', () => {
    const meters = haversineMeters({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 })
    expect(meters).toBeGreaterThan(110_000)
    expect(meters).toBeLessThan(112_000)
  })

  it('picks the nearest pin inside the radius and ignores sites with no pin', () => {
    const unpinned = site({ id: 'plain', name: 'No Pin' })
    const match = nearestJobsite([unpinned, other, yard], { latitude: 10.0001, longitude: 20.0001 }, 350)
    expect(match?.jobsite.id).toBe('yard')
  })

  it('does not match a photo to a jobsite outside the radius', () => {
    expect(nearestJobsite([yard], { latitude: 10.01, longitude: 20 }, 350)).toBeNull()
  })
})

describe('dump suggestions never use where you are standing', () => {
  const standing = site({ id: 'here', name: 'Where I Am', latitude: 39.7, longitude: -104.9, lastUsedAt: 2 })
  const photoSite = site({ id: 'there', name: 'Photo Site', latitude: 10.5, longitude: 20.25, lastUsedAt: 1 })

  it('matches EXIF coordinates even when another jobsite is selected', () => {
    const suggestion = suggestJobsiteForPhoto({
      latitude: 10.5,
      longitude: 20.25,
      gpsSource: 'exif',
      jobsites: [standing, photoSite],
      selectedJobsiteId: standing.id,
      radiusMeters: 350,
    })
    expect(suggestion.jobsiteId).toBe(photoSite.id)
    expect(suggestion.source).toBe('exif')
  })

  it('does not fall back to the selected jobsite when EXIF GPS matches nothing', () => {
    const suggestion = suggestJobsiteForPhoto({
      latitude: 1,
      longitude: 1,
      gpsSource: 'exif',
      jobsites: [standing, photoSite],
      selectedJobsiteId: standing.id,
      radiusMeters: 350,
    })
    expect(suggestion.jobsiteId).toBeNull()
    expect(suggestion.reason).toMatch(/not used/i)
  })

  it('ignores coordinates unless they came from EXIF', () => {
    const suggestion = suggestJobsiteForPhoto({
      latitude: standing.latitude,
      longitude: standing.longitude,
      gpsSource: 'none',
      jobsites: [standing],
      selectedJobsiteId: null,
    })
    expect(suggestion.jobsiteId).toBeNull()
  })

  it('uses the picked jobsite only when the photo has no location', () => {
    const suggestion = suggestJobsiteForPhoto({
      latitude: null,
      longitude: null,
      gpsSource: 'none',
      jobsites: [standing],
      selectedJobsiteId: standing.id,
    })
    expect(suggestion.jobsiteId).toBe(standing.id)
    expect(suggestion.source).toBe('selected')
    expect(suggestion.reason).toMatch(/not used/i)
  })

  it('keeps device GPS off dumped photos and on new captures', () => {
    const device = { latitude: 39.7, longitude: -104.9 }
    expect(photoGpsForIngest('dump', { latitude: null, longitude: null }, device)).toEqual({
      latitude: null,
      longitude: null,
      gpsSource: 'none',
    })
    expect(photoGpsForIngest('capture', { latitude: null, longitude: null }, device).gpsSource).toBe('device')
    expect(
      photoGpsForIngest('dump', { latitude: 10.5, longitude: 20.25 }, device),
    ).toMatchObject({ gpsSource: 'exif', latitude: 10.5 })
  })
})

describe('allowlist fails closed', () => {
  it('parses emails and rejects an empty list', () => {
    expect(parseAllowlist(' Ryan@Example.com, nataly@example.com ')).toEqual([
      'ryan@example.com',
      'nataly@example.com',
    ])
    expect(isEmailAllowed('ryan@example.com', [])).toBe(false)
    expect(isEmailAllowed('ryan@example.com', ['ryan@example.com'])).toBe(true)
    expect(isEmailAllowed('someone@else.com', ['ryan@example.com'])).toBe(false)
  })
})

describe('oauth', () => {
  it('rejects a token response whose state does not match', () => {
    expect(parseOAuthHash('#access_token=abc&expires_in=10&state=nope', 'expected').type).toBe('state_mismatch')
    expect(parseOAuthHash('', null).type).toBe('none')
  })

  it('accepts a matching token and requires the Drive scope', () => {
    const result = parseOAuthHash(
      '#access_token=abc&expires_in=3600&state=expected&scope=https://www.googleapis.com/auth/drive',
      'expected',
    )
    expect(result.type).toBe('success')
    if (result.type === 'success') {
      expect(hasDriveScope(result.scope)).toBe(true)
      expect(result.expiresIn).toBe(3600)
    }
    expect(hasDriveScope('https://www.googleapis.com/auth/drive.file')).toBe(false)
  })

  it('sends the GitHub Pages redirect exactly, and localhost for local dev', () => {
    expect(oauthRedirectUri('https://naty3lo2.github.io/newland-cam/')).toBe(GITHUB_PAGES_REDIRECT_URI)
    expect(oauthRedirectUri('https://naty3lo2.github.io/newland-cam')).toBe(GITHUB_PAGES_REDIRECT_URI)
    expect(oauthRedirectUri('https://naty3lo2.github.io/newland-cam/index.html')).toBe(GITHUB_PAGES_REDIRECT_URI)
    expect(oauthRedirectUri('https://naty3lo2.github.io/newland-cam/#access_token=abc&state=s')).toBe(
      GITHUB_PAGES_REDIRECT_URI,
    )
    expect(GITHUB_PAGES_REDIRECT_URI).toBe('https://naty3lo2.github.io/newland-cam/')
    expect(oauthRedirectUri('http://localhost:4731/')).toBe(LOCAL_REDIRECT_URI)
    expect(oauthRedirectUri('http://127.0.0.1:4731/')).toBe('http://localhost:4731/')
  })

  it('keeps the production and localhost redirects byte-identical, including on a preview build', () => {
    const cases: Array<[string, string]> = [
      ['https://naty3lo2.github.io/newland-cam/', 'https://naty3lo2.github.io/newland-cam/'],
      ['https://naty3lo2.github.io/newland-cam', 'https://naty3lo2.github.io/newland-cam/'],
      ['https://naty3lo2.github.io/newland-cam/index.html', 'https://naty3lo2.github.io/newland-cam/'],
      ['https://naty3lo2.github.io/newland-cam/#access_token=abc&state=s', 'https://naty3lo2.github.io/newland-cam/'],
      ['http://localhost:4731/', 'http://localhost:4731/'],
      ['http://127.0.0.1:4731/', 'http://localhost:4731/'],
      ['http://127.0.0.1:4731/index.html?x=1#token', 'http://localhost:4731/'],
    ]
    for (const appEnv of [undefined, 'production', 'development', 'preview']) {
      for (const [input, expected] of cases) {
        expect(oauthRedirectUri(input, appEnv)).toBe(expected)
      }
    }
    expect(oauthRedirectUri('https://cubd-cam-preview.pages.dev/queue?x=1#token', 'preview')).toBe(
      'https://cubd-cam-preview.pages.dev/',
    )
    expect(oauthRedirectUri('https://other-preview.pages.dev/any', 'preview')).toBe('https://other-preview.pages.dev/')
    expect(oauthRedirectUri('https://example.com/keep?a=1#b', 'production')).toBe('https://example.com/keep')
  })

  it('treats a token as stale a minute early', () => {
    expect(isTokenFresh(1_000_060, 1_000_000)).toBe(false)
    expect(isTokenFresh(1_120_000, 1_000_000)).toBe(true)
  })
})

describe('filenames, tags, and drive metadata', () => {
  it('puts the camera clock and a content hash in the filename', () => {
    expect(stampFromExifLocal('2024:06:15 08:30:45', new Date(0))).toBe('20240615-083045')
    expect(exifLocalToIso('2024:06:15 08:30:45', '-06:00')).toBe('2024-06-15T08:30:45-06:00')
    expect(exifLocalToIso('2024:06:15 08:30:45', null)).toBeNull()
    expect(buildPhotoFilename('20240615-083045', 'abcdef1234567890', 'IMG.HEIC', 'image/heic')).toBe(
      '20240615-083045_abcdef12.heic',
    )
  })

  it('defaults a skipped tag and a legacy Uncategorized tag to Photos', () => {
    expect(resolveTag(null)).toBe('Photos')
    expect(resolveTag(undefined)).toBe('Photos')
    expect(resolveTag('Uncategorized')).toBe('Photos')
    expect(resolveTag(' uncategorized ')).toBe('Photos')
    expect(resolveTag('Before')).toBe('Before')
    expect(tagForFolder(null)).toBe('Photos')
    expect(tagForFolder('Uncategorized')).toBe('Photos')
    expect(tagForFolder('Before')).toBe('Before')
  })

  it('does not grant public access and omits modifiedTime without a timezone', () => {
    const item = meta()
    const metadata = driveFileMetadata(item, ['folder'], 'jobsite-folder')
    expect(metadata.modifiedTime).toBeUndefined()
    expect(metadata).not.toHaveProperty('permissions')
    expect(JSON.stringify(metadata)).not.toContain('anyone')
    const dated = driveFileMetadata(meta({ capturedAtIso: '2024-06-15T14:30:45.000Z' }), ['folder'], 'jobsite-folder')
    expect(dated.modifiedTime).toBe('2024-06-15T14:30:45.000Z')
    const props = dated.appProperties as Record<string, string>
    expect(props.contentHash).toHaveLength(64)
    expect(props.jobsiteFolderId).toBe('jobsite-folder')
    expect(props.createdBy).toBe('newland-cam')
    expect(props.appVersion).toBe('1.0.0')
    expect(props.source).toBe('newland-cam')
  })

  it('dedupes per jobsite, not globally', () => {
    const hash = 'abc'
    expect(dedupKey('a', hash)).not.toBe(dedupKey('b', hash))
  })
})

describe('queue honesty', () => {
  it('does not call a waiting photo uploaded', () => {
    expect(
      uploadStatusLabel({
        status: 'queued',
        connected: false,
        online: true,
        error: null,
        progress: 0,
        retryAfter: null,
      }),
    ).toMatch(/not connected/i)
    expect(queueSummary({ queued: 2, uploading: 0, failed: 0, done: 0, duplicate: 0, draft: 1 })).toBe('3 waiting')
    expect(connectionBanner('unconfigured')?.body).toMatch(/marked as sent/i)
    expect(connectionBanner('signed_in')).toBeNull()
  })

  it('retries transient failures and stops on an expired sign-in', () => {
    const auth = classifyUploadError(new DriveAuthError(), 1, 1_000)
    expect(auth.authExpired).toBe(true)
    expect(auth.status).toBe('queued')
    expect(auth.attempts).toBe(0)
    const network = classifyUploadError(new NetworkError(), 1, 1_000)
    expect(network.status).toBe('queued')
    expect(network.retryAfter).toBe(6_000)
    expect(network.stop).toBe(true)
    const fatal = classifyUploadError(new DriveRequestError(403, 'nope'), 1, 1_000)
    expect(fatal.status).toBe('failed')
    expect(fatal.stop).toBe(false)
  })
})

describe('drive jobsite merge', () => {
  it('attaches an existing local jobsite instead of duplicating it', () => {
    const local = [site({ id: 'local', name: 'River Warehouse', latitude: 1, longitude: 2 })]
    const merged = mergeDriveJobsites(local, [{ id: 'drive-1', name: 'river warehouse' }], 50, () => 'new')
    expect(merged).toHaveLength(1)
    expect(merged[0]?.driveFolderId).toBe('drive-1')
    expect(merged[0]?.latitude).toBe(1)
    expect(merged[0]?.name).toBe('River Warehouse')
  })

  it('adds a Drive folder that is not on the phone yet', () => {
    const merged = mergeDriveJobsites([], [{ id: 'drive-2', name: 'North Shop' }], 50, () => 'created')
    expect(merged[0]).toMatchObject({ id: 'created', name: 'North Shop', driveFolderId: 'drive-2', latitude: null })
  })
})

describe('exif', () => {
  it('reads GPS and the camera clock from a fixture photo', async () => {
    const bytes = readFileSync(new URL('./fixtures/with-gps.jpg', import.meta.url))
    const clock = await readPhotoClock(new Blob([bytes], { type: 'image/jpeg' }))
    expect(clock.latitude).toBeCloseTo(10.5, 2)
    expect(clock.longitude).toBeCloseTo(20.25, 2)
    expect(clock.local).toBe('2024:06:15 08:30:45')
    expect(clock.iso).toBe('2024-06-15T08:30:45-06:00')
  })

  it('does not invent a location when the photo has no EXIF', async () => {
    const bytes = readFileSync(new URL('./fixtures/no-gps.jpg', import.meta.url))
    const clock = await readPhotoClock(new Blob([bytes], { type: 'image/jpeg' }))
    expect(clock.latitude).toBeNull()
    expect(clock.longitude).toBeNull()
    expect(clock.local).toBeNull()
  })

  it('hashes the original bytes', async () => {
    const bytes = readFileSync(new URL('./fixtures/no-gps.jpg', import.meta.url))
    const hash = await sha256Hex(new Blob([bytes]))
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(await sha256Hex(new Blob([bytes]))).toBe(hash)
  })
})
