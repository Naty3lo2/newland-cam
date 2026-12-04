import { PREVIEW_RIBBON_TEXT, PREVIEW_THEME_COLOR } from '../config/previewIdentity'

/** Persistent bar. The production build drops the element because the check is false. */
export function PreviewRibbon() {
  if (import.meta.env.VITE_APP_ENV !== 'preview') return null
  return (
    <div
      data-testid="preview-ribbon"
      className="pointer-events-none absolute inset-x-0 top-0 z-[70] text-center text-[12px] font-semibold tracking-[0.14em] text-white"
      style={{ background: PREVIEW_THEME_COLOR, paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="px-3 py-1">{PREVIEW_RIBBON_TEXT}</div>
    </div>
  )
}
