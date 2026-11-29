/**
 * Home Screen and favicon choice for one company.
 *
 * A logo sits on a solid square. The phone rounds the corners.
 * No logo means the gold camera, drawn from the brand colors.
 */

/** Artwork width ÷ icon width. 560px on the 1024 master, about 55%. */
export const LOGO_WIDTH_FRACTION = 560 / 1024

/** Maskable icons keep the artwork inside the safe zone. About 45% of the width. */
export const MASKABLE_LOGO_WIDTH_FRACTION = 0.45

/** Solid square behind a logo. Concept 1. */
export const DEFAULT_ICON_BACKGROUND = '#11161c'

/** Same inset the gold camera icon has used. Maskable is pulled in further. */
export const CAMERA_PADDING = 0.08
export const CAMERA_MASKABLE_PADDING = 0.28

/**
 * Service worker precache name. Bump the number when icon files change so
 * phones drop the old icons. Keep the same string in `vite.config.ts`.
 * iPhones still keep a Home Screen icon until it is deleted and added again.
 */
export const ICON_CACHE_ID = 'newland-cam-icons-2'

/** Query on icon URLs so a browser fetches the new file. Same string in `vite.config.ts`. */
export const ICON_ASSET_VERSION = '2'

export type IconKindInput = {
  appIcon?: string | null
  iconBackgroundColor?: string | null
  cameraBackground: string
  cameraStroke: string
}

export type LogoIconPlan = {
  kind: 'logo'
  logoPath: string
  backgroundColor: string
  logoWidthFraction: number
  maskableLogoWidthFraction: number
}

export type CameraIconPlan = {
  kind: 'camera'
  backgroundColor: string
  strokeColor: string
}

export type AppIconPlan = LogoIconPlan | CameraIconPlan

const HEX = /^#[0-9a-fA-F]{6}$/

export function resolveAppIcon(input: IconKindInput): AppIconPlan {
  const logoPath = input.appIcon?.trim() ?? ''
  if (!logoPath) {
    return {
      kind: 'camera',
      backgroundColor: input.cameraBackground,
      strokeColor: input.cameraStroke,
    }
  }
  const raw = input.iconBackgroundColor?.trim() || DEFAULT_ICON_BACKGROUND
  if (!HEX.test(raw)) {
    throw new Error(`iconBackgroundColor must be a #rrggbb color, got ${raw}`)
  }
  return {
    kind: 'logo',
    logoPath,
    backgroundColor: raw.toLowerCase(),
    logoWidthFraction: LOGO_WIDTH_FRACTION,
    maskableLogoWidthFraction: MASKABLE_LOGO_WIDTH_FRACTION,
  }
}

export type LogoPlacement = {
  drawWidth: number
  drawHeight: number
  left: number
  top: number
}

/** Center the logo. Width is `fraction` of the icon. Height keeps the logo's shape. */
export function logoPlacement(
  iconSize: number,
  fraction: number,
  logoWidth: number,
  logoHeight: number,
): LogoPlacement {
  if (!(logoWidth > 0) || !(logoHeight > 0)) {
    throw new Error('logo has no visible pixels')
  }
  const targetWidth = Math.max(1, Math.round(iconSize * fraction))
  let drawWidth = targetWidth
  let drawHeight = Math.max(1, Math.round((logoHeight * targetWidth) / logoWidth))
  if (drawHeight > iconSize) {
    drawWidth = Math.max(1, Math.round((drawWidth * iconSize) / drawHeight))
    drawHeight = iconSize
  }
  const left = Math.round((iconSize - drawWidth) / 2)
  const top = Math.round((iconSize - drawHeight) / 2)
  return { drawWidth, drawHeight, left, top }
}
