const memory = new Map<string, string>()

export async function reverseGeocode(latitude: number, longitude: number): Promise<string | null> {
  const key = `${latitude.toFixed(3)},${longitude.toFixed(3)}`
  const cached = memory.get(key)
  if (cached) return cached
  try {
    const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client')
    url.searchParams.set('latitude', String(latitude))
    url.searchParams.set('longitude', String(longitude))
    url.searchParams.set('localityLanguage', 'en')
    const response = await fetch(url)
    if (!response.ok) return null
    const data = (await response.json()) as { locality?: string; city?: string; principalSubdivision?: string }
    const place = data.locality || data.city || ''
    const region = data.principalSubdivision || ''
    const label = [place, region].filter(Boolean).join(', ')
    if (!label) return null
    memory.set(key, label)
    return label
  } catch {
    return null
  }
}
