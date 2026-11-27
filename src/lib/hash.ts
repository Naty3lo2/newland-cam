export async function sha256Hex(blob: Blob): Promise<string> {
  if (!crypto.subtle) {
    throw new Error('This browser cannot fingerprint photos. Open Newland Cam over HTTPS.')
  }
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function dedupKey(jobsiteId: string, hash: string): string {
  return `${jobsiteId}:${hash}`
}
