export function formatLocalStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

export function formatExifLocal(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}:${pad(date.getMonth() + 1)}:${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function stampFromExifLocal(raw: string | null | undefined, fallback: Date): string {
  if (raw) {
    const match = raw.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/)
    if (match) return `${match[1]}${match[2]}${match[3]}-${match[4]}${match[5]}${match[6]}`
  }
  return formatLocalStamp(fallback)
}

export function exifLocalToIso(raw: string | null | undefined, offset: string | null | undefined): string | null {
  if (!raw || !offset || !/^[+-]\d{2}:\d{2}$/.test(offset)) return null
  const match = raw.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/)
  if (!match) return null
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}${offset}`
}

export function extensionFor(name: string, mime: string): string {
  const match = name.toLowerCase().match(/\.([a-z0-9]{1,5})$/)
  const ext = match?.[1]
  if (ext === 'jpeg' || ext === 'jpg') return 'jpg'
  if (ext === 'tiff') return 'tif'
  if (ext && ['png', 'webp', 'heic', 'heif', 'gif', 'tif'].includes(ext)) return ext
  if (mime === 'image/png') return 'png'
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/heic' || mime === 'image/heif') return 'heic'
  if (mime === 'image/gif') return 'gif'
  if (mime === 'text/plain') return 'txt'
  return 'jpg'
}

export function buildPhotoFilename(stamp: string, hash: string, name: string, mime: string): string {
  return `${stamp}_${hash.slice(0, 8)}.${extensionFor(name, mime)}`
}

/** `2026-11-27 5:40 PM` for the first line of a jobsite note. */
export function formatNoteWhen(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const suffix = date.getHours() >= 12 ? 'PM' : 'AM'
  const hour12 = date.getHours() % 12 || 12
  return `${date.getFullYear()}-${month}-${day} ${hour12}:${minutes} ${suffix}`
}

/** Minute precision, matching `20261124-0900_site-walk.txt`. */
export function formatNoteStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}

export function buildNoteFilename(stamp: string, noteSlug?: string | null): string {
  const slug = noteSlug?.trim()
  return slug ? `${stamp}_${slug}.txt` : `${stamp}_note.txt`
}

export function audioExtension(mime: string): string {
  const lower = mime.toLowerCase()
  if (lower.includes('webm')) return 'webm'
  if (lower.includes('ogg')) return 'ogg'
  if (lower.includes('wav')) return 'wav'
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3'
  return 'm4a'
}

export function buildNoteAudioFilename(stamp: string, mime: string, part = 1): string {
  const ext = audioExtension(mime)
  return part <= 1 ? `${stamp}_note.${ext}` : `${stamp}_note-${part}.${ext}`
}
