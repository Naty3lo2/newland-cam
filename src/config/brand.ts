/**
 * White-label config for one CUB³D contractor deployment.
 *
 * Change this file to rebrand a new client: names, colors, the header
 * photo and logo, Drive folder names, speech language, and how far a GPS
 * ping can sit from a jobsite pin.
 * Authorized Google accounts are NOT stored here. Set VITE_ALLOWED_EMAILS
 * at deploy time so addresses never have to be committed.
 *
 * The pre-paint background in index.html is filled from these colors by Vite.
 * Home Screen icons are built by `npm run icons` from `appIcon` and
 * `iconBackgroundColor`. A blank `appIcon` keeps the gold camera.
 */

/** Folder names for photos. The camera only offers `pickerTags`. `defaultTag` is the untagged folder. */
export const TAGS = ['Before', 'Progress', 'After', 'Photos'] as const
export type Tag = (typeof TAGS)[number]

export const PICKER_TAGS = ['Before', 'Progress', 'After'] as const
export type PickerTag = (typeof PICKER_TAGS)[number]

/**
 * Per-company switches. Newland has Archive & Hide on. Another company
 * changes this file; do not fork the repo. While `archiveHide` is off, the
 * app does not write job-folder metadata and the Jobs screen stays one list.
 */
export const features: { archiveHide: boolean } = {
  archiveHide: true,
}

/**
 * How long one upload attempt may wait. Another company changes these numbers
 * here. They are not Newland-only. See `src/lib/uploadLimits.ts` for the names.
 */
export const uploadLimits = {
  /** No new upload bytes for this long aborts that attempt. */
  stallMs: 45_000,
  /** One whole attempt, including folder lookup, cannot run longer than this. */
  attemptMs: 5 * 60_000,
  /** One Drive metadata request cannot run longer than this. */
  requestMs: 45_000,
} as const

export const brand = {
  companyName: 'Newland General Construction',
  appName: 'Newland Cam',
  appNameShort: 'NEWLAND CAM',
  subtitle: 'GENERAL CONSTRUCTION',
  /**
   * Header mark with a transparent background. A blank value shows the name only.
   * Path is inside `public/`. The header adds the site base (`/` locally, `/newland-cam/` on Pages).
   */
  logo: 'brand/newland/logo.png',
  /**
   * Home Screen icon. Path from the repo root to a transparent logo, or ''
   * for the gold camera. `npm run icons` rebuilds the files. The phone rounds
   * the square; this file does not.
   */
  appIcon: 'public/brand/newland/logo.png',
  /** Solid square behind `appIcon`. Ignored when `appIcon` is blank. */
  iconBackgroundColor: '#11161c',
  /** Background photo for the header. Wide, not a logo. Blank value is a plain plate. */
  headerImage: 'brand/newland/header.webp',
  headerImageFallback: 'brand/newland/header.jpg',
  /** Plate behind the photo. The fade over the photo uses `--nc-bg` from `colors.background`. */
  backgroundColor: '#0c1014',
  accentPrimary: '#f3f0e8',
  accentSecondary: '#c8d0d6',
  /** 0 leaves more of the photo. 1 fades it toward the app background. Sets `--nc-header-gradient`. */
  headerGradientStrength: 0.9,
  /** Height of the header below the notch, in pixels. The notch is added on top. */
  headerHeight: 104,
  description:
    'Private jobsite camera for Newland General Construction. Photos upload into the company Google Drive.',
  storageKey: 'newland-cam',
  driveRootFolder: 'Newland General Construction',
  jobsFolderName: 'Jobs',
  notesFolderName: 'Jobsite Notes',
  tags: TAGS,
  pickerTags: PICKER_TAGS,
  /**
   * Folder for a photo with no Before / Progress / After tag.
   * Newland uses Photos. A company whose default is still Uncategorized does not rename existing folders.
   */
  defaultTag: 'Photos' as Tag,
  /** Jobsite pins within this distance are treated as the same project. */
  matchRadiusMeters: 350,
  speechLang: 'en-US',
  colors: {
    background: '#0c1014',
    backgroundDeep: '#07090b',
    card: '#1a222b',
    cardRaised: '#212b36',
    line: '#31404c',
    text: '#f3f0e8',
    muted: '#93a0aa',
    sage: '#a3b18a',
    gold: '#c9a46a',
    goldInk: '#1c160e',
    danger: '#e08b73',
    ok: '#8fbf88',
    warning: '#e0c27a',
  },
  /**
   * Narrowest scope that can both list Newland's existing folders and upload
   * into them. `drive.file` only sees files this app created or the user
   * picked one-by-one, so it cannot match an existing Jobs tree and would
   * create duplicate folders. See SETUP.md.
   */
  oauthScopes: [
    'https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/userinfo.email',
  ] as const,
  features,
  upload: uploadLimits,
} as const

export type Brand = typeof brand

export function isTag(value: string): value is Tag {
  return (brand.tags as readonly string[]).includes(value)
}

/** Older queues stored this name. Match ignores capital letters and surrounding spaces. */
const LEGACY_UNTAGGED_TAG = 'Uncategorized'

export function resolveTag(selected: string | null | undefined): Tag {
  if (selected && selected.trim().toLowerCase() === LEGACY_UNTAGGED_TAG.toLowerCase()) return brand.defaultTag
  if (selected && isTag(selected)) return selected
  return brand.defaultTag
}
