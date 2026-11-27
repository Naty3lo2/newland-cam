import exifr from 'exifr'
import { exifLocalToIso } from './filename'

export type PhotoClock = {
  local: string | null
  offset: string | null
  iso: string | null
  latitude: number | null
  longitude: number | null
}

function asExifString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const pad = (part: number) => String(part).padStart(2, '0')
    return `${value.getFullYear()}:${pad(value.getMonth() + 1)}:${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  return null
}

const EMPTY: PhotoClock = {
  local: null,
  offset: null,
  iso: null,
  latitude: null,
  longitude: null,
}

/**
 * Read GPS and the camera clock from the original file.
 * Returns an empty clock when the photo has no EXIF. Never invents a location.
 */
export async function readPhotoClock(file: Blob): Promise<PhotoClock> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const [gps, raw] = await Promise.all([
      exifr.gps(bytes).catch(() => null) as Promise<{ latitude?: number; longitude?: number } | null>,
      exifr
        .parse(bytes, {
          pick: ['DateTimeOriginal', 'CreateDate', 'OffsetTimeOriginal'],
          reviveValues: false,
        })
        .catch(() => null) as Promise<Record<string, unknown> | null>,
    ])
    const local = asExifString(raw?.DateTimeOriginal) ?? asExifString(raw?.CreateDate)
    const offsetRaw = raw?.OffsetTimeOriginal
    const offset = typeof offsetRaw === 'string' && /^[+-]\d{2}:\d{2}$/.test(offsetRaw) ? offsetRaw : null
    const latitude = typeof gps?.latitude === 'number' && Number.isFinite(gps.latitude) ? gps.latitude : null
    const longitude = typeof gps?.longitude === 'number' && Number.isFinite(gps.longitude) ? gps.longitude : null
    return {
      local,
      offset,
      iso: exifLocalToIso(local, offset),
      latitude,
      longitude,
    }
  } catch {
    return EMPTY
  }
}
