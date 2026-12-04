/**
 * @vitest-environment happy-dom
 */
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { PreviewRibbon } from './PreviewRibbon'
import { applyPreviewDocumentTitles } from '../lib/previewChrome'
import { PREVIEW_APP_NAME_DEFAULT, PREVIEW_RIBBON_TEXT } from '../config/previewIdentity'

describe('preview chrome', () => {
  let host: HTMLDivElement
  let root: Root

  afterEach(() => {
    act(() => root?.unmount())
    host?.remove()
  })

  it('does not render the ribbon outside the preview build', () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => {
      root.render(<PreviewRibbon />)
    })
    expect(host.querySelector('[data-testid="preview-ribbon"]')).toBeNull()
    expect(host.textContent).not.toContain(PREVIEW_RIBBON_TEXT)
  })

  it('writes the preview name into the document title and the Home Screen title', () => {
    document.head.innerHTML = '<meta name="apple-mobile-web-app-title" content="Newland Cam">'
    document.title = 'Newland Cam'
    applyPreviewDocumentTitles(document, PREVIEW_APP_NAME_DEFAULT)
    expect(document.title).toBe(PREVIEW_APP_NAME_DEFAULT)
    expect(document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content')).toBe(
      PREVIEW_APP_NAME_DEFAULT,
    )
  })
})
