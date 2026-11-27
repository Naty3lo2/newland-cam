export type LatLng = { latitude: number; longitude: number }

export function haversineMeters(a: LatLng, b: LatLng): number {
  const earth = 6_371_000
  const toRad = (degrees: number) => (degrees * Math.PI) / 180
  const dLat = toRad(b.latitude - a.latitude)
  const dLng = toRad(b.longitude - a.longitude)
  const lat1 = toRad(a.latitude)
  const lat2 = toRad(b.latitude)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return ''
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

type Pinned = {
  id: string
  latitude: number | null
  longitude: number | null
  lastUsedAt: number
}

export function nearestJobsite<T extends Pinned>(
  jobsites: readonly T[],
  point: LatLng,
  radiusMeters: number,
): { jobsite: T; distanceMeters: number } | null {
  let best: { jobsite: T; distanceMeters: number } | null = null
  for (const jobsite of jobsites) {
    if (jobsite.latitude == null || jobsite.longitude == null) continue
    const distanceMeters = haversineMeters(point, {
      latitude: jobsite.latitude,
      longitude: jobsite.longitude,
    })
    if (distanceMeters > radiusMeters) continue
    if (
      !best ||
      distanceMeters < best.distanceMeters - 0.5 ||
      (Math.abs(distanceMeters - best.distanceMeters) <= 0.5 && jobsite.lastUsedAt > best.jobsite.lastUsedAt)
    ) {
      best = { jobsite, distanceMeters }
    }
  }
  return best
}
