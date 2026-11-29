/**
 * Header settings for one company. Every field can be left out.
 * `resolveBrandHeader` fills the gaps so the header still renders.
 */

export type BrandHeaderConfig = {
  logo?: string | null
  appName?: string
  subtitle?: string
  headerImage?: string | null
  headerImageFallback?: string | null
  backgroundColor?: string
  accentPrimary?: string
  accentSecondary?: string
  /** 0 leaves the photo clearer. 1 fades it toward the app background. */
  headerGradientStrength?: number
  /** Height of the header below the notch, in pixels. */
  headerHeight?: number
}

export type ResolvedBrandHeader = {
  logo: string | null
  appName: string
  subtitle: string
  headerImage: string | null
  headerImageFallback: string | null
  backgroundColor: string
  accentPrimary: string
  accentSecondary: string
  headerGradientStrength: number
  headerHeight: number
}

export const headerBrandDefaults: ResolvedBrandHeader = {
  logo: null,
  appName: 'Cam',
  subtitle: '',
  headerImage: null,
  headerImageFallback: null,
  backgroundColor: 'var(--nc-bg)',
  accentPrimary: 'var(--nc-text)',
  accentSecondary: 'var(--nc-muted)',
  headerGradientStrength: 0.85,
  headerHeight: 104,
}

function cleanPath(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function cleanText(value: string | undefined, fallback: string): string {
  if (value == null) return fallback
  const trimmed = value.trim()
  return trimmed === '' ? fallback : trimmed
}

function clampStrength(value: number | undefined): number {
  if (value == null || !Number.isFinite(value)) return headerBrandDefaults.headerGradientStrength
  return Math.min(1, Math.max(0, value))
}

export function resolveBrandHeader(config?: BrandHeaderConfig | null): ResolvedBrandHeader {
  const source = config ?? {}
  const height = source.headerHeight
  return {
    logo: cleanPath(source.logo),
    appName: cleanText(source.appName, headerBrandDefaults.appName),
    subtitle: source.subtitle == null ? headerBrandDefaults.subtitle : source.subtitle.trim(),
    headerImage: cleanPath(source.headerImage),
    headerImageFallback: cleanPath(source.headerImageFallback),
    backgroundColor: cleanText(source.backgroundColor, headerBrandDefaults.backgroundColor),
    accentPrimary: cleanText(source.accentPrimary, headerBrandDefaults.accentPrimary),
    accentSecondary: cleanText(source.accentSecondary, headerBrandDefaults.accentSecondary),
    headerGradientStrength: clampStrength(source.headerGradientStrength),
    headerHeight:
      height != null && Number.isFinite(height) && height >= 64 ? height : headerBrandDefaults.headerHeight,
  }
}

/** Prefix a public-folder path with the site base. Dev is `/`. GitHub Pages is `/newland-cam/`. */
export function brandAssetUrl(path: string | null): string | null {
  if (!path) return null
  if (/^(?:https?:|data:|blob:)/i.test(path)) return path
  const base = import.meta.env.BASE_URL || '/'
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}${path.replace(/^\/+/, '')}`
}
