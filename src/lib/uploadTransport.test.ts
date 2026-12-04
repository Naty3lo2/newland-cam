import { describe, expect, it } from 'vitest'
import { consultUploadTransport, registerUploadTransport, setShortenedUploadLimits, shortenedUploadLimits } from './uploadTransport'

describe('upload transport seam', () => {
  it('ignores a registered hook outside the preview build', () => {
    registerUploadTransport(() => ({ action: 'hang' }))
    expect(consultUploadTransport({ phase: 'before-send', total: 10 })).toEqual({ action: 'continue' })
    expect(consultUploadTransport({ phase: 'confirmed', fileId: 'abc' })).toEqual({ action: 'continue' })
    setShortenedUploadLimits(true)
    expect(shortenedUploadLimits()).toBe(false)
    registerUploadTransport(null)
  })
})
