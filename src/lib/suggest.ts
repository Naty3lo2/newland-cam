import { brand } from '../config/brand'
import type { GpsSource, Jobsite, SuggestionSource } from '../types'
import { nearestJobsite } from './geo'

export type PhotoSuggestion = {
  jobsiteId: string | null
  jobsiteName: string | null
  distanceMeters: number | null
  source: SuggestionSource
  reason: string
}

/**
 * Dump-flow matching.
 * EXIF coordinates may choose a jobsite. Device GPS is intentionally ignored:
 * an older camera-roll photo was not necessarily taken where Ryan is standing.
 */
export function suggestJobsiteForPhoto(input: {
  latitude: number | null
  longitude: number | null
  gpsSource: GpsSource
  jobsites: readonly Jobsite[]
  selectedJobsiteId: string | null
  radiusMeters?: number
}): PhotoSuggestion {
  const radius = input.radiusMeters ?? brand.matchRadiusMeters

  if (input.gpsSource === 'exif' && input.latitude != null && input.longitude != null) {
    const nearest = nearestJobsite(
      input.jobsites,
      { latitude: input.latitude, longitude: input.longitude },
      radius,
    )
    if (nearest) {
      return {
        jobsiteId: nearest.jobsite.id,
        jobsiteName: nearest.jobsite.name,
        distanceMeters: nearest.distanceMeters,
        source: 'exif',
        reason: 'Matched from the location stored in the photo.',
      }
    }
    return {
      jobsiteId: null,
      jobsiteName: null,
      distanceMeters: null,
      source: 'none',
      reason:
        "No saved jobsite is near this photo's location. Pick one. Where you are standing was not used.",
    }
  }

  const selected = input.selectedJobsiteId
    ? (input.jobsites.find((jobsite) => jobsite.id === input.selectedJobsiteId) ?? null)
    : null
  if (selected) {
    return {
      jobsiteId: selected.id,
      jobsiteName: selected.name,
      distanceMeters: null,
      source: 'selected',
      reason:
        'No location is stored in this photo. Using the jobsite you picked. Where you are standing was not used.',
    }
  }
  return {
    jobsiteId: null,
    jobsiteName: null,
    distanceMeters: null,
    source: 'none',
    reason:
      'No location is stored in this photo, and no jobsite is selected. Pick a project. Where you are standing was not used.',
  }
}
