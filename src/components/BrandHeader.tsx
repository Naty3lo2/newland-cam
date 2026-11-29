import type { CSSProperties } from 'react'
import { brand } from '../config/brand'
import { brandAssetUrl, resolveBrandHeader, type BrandHeaderConfig } from '../config/headerBrand'

/**
 * Compact company header. The photo is a background layer. The logo and
 * the name sit in front of it at full opacity. Screen titles stay below this.
 */
export function BrandHeader({ config = brand }: { config?: BrandHeaderConfig }) {
  const resolved = resolveBrandHeader(config)
  const logo = brandAssetUrl(resolved.logo)
  const photo = brandAssetUrl(resolved.headerImage)
  const fallback = brandAssetUrl(resolved.headerImageFallback)
  const imgSrc = fallback ?? photo
  const showPhoto = imgSrc != null
  const style = {
    '--nc-header-gradient': `${Math.round(resolved.headerGradientStrength * 100)}%`,
    '--nc-header-height': `${resolved.headerHeight}px`,
    '--nc-header-bg': resolved.backgroundColor,
    '--nc-header-accent': resolved.accentPrimary,
    '--nc-header-accent-2': resolved.accentSecondary,
  } as CSSProperties

  return (
    <header className="brand-header shrink-0" style={style} data-testid="brand-header">
      {showPhoto && (
        <div className="brand-header__media" aria-hidden="true">
          <picture>
            {photo && imgSrc !== photo ? <source srcSet={photo} type="image/webp" /> : null}
            <img className="brand-header__photo" src={imgSrc} alt="" data-testid="brand-header-image" />
          </picture>
          <div className="brand-header__scrim" />
        </div>
      )}
      <div className="brand-header__fg">
        {logo ? <img className="brand-header__logo" src={logo} alt="" data-testid="brand-header-logo" /> : null}
        <div className="brand-header__words">
          <p className="brand-header__name" data-testid="brand-header-name">
            {resolved.appName}
          </p>
          {resolved.subtitle ? (
            <p className="brand-header__subtitle" data-testid="brand-header-subtitle">
              {resolved.subtitle}
            </p>
          ) : null}
        </div>
      </div>
    </header>
  )
}
