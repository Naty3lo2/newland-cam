import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CAMERA_MASKABLE_PADDING,
  CAMERA_PADDING,
  DEFAULT_ICON_BACKGROUND,
  ICON_ASSET_VERSION,
  ICON_CACHE_ID,
  LOGO_WIDTH_FRACTION,
  MASKABLE_LOGO_WIDTH_FRACTION,
  logoPlacement,
  resolveAppIcon,
} from './appIcon'
import { brand } from './brand'

const root = fileURLToPath(new URL('../..', import.meta.url))
const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('resolveAppIcon', () => {
  it('uses the company logo on the charcoal square', () => {
    expect(
      resolveAppIcon({
        appIcon: 'public/brand/newland/logo.png',
        iconBackgroundColor: '#11161C',
        cameraBackground: '#0c1014',
        cameraStroke: '#c9a46a',
      }),
    ).toEqual({
      kind: 'logo',
      logoPath: 'public/brand/newland/logo.png',
      backgroundColor: '#11161c',
      logoWidthFraction: LOGO_WIDTH_FRACTION,
      maskableLogoWidthFraction: MASKABLE_LOGO_WIDTH_FRACTION,
    })
  })

  it('uses the default charcoal when the icon color is blank', () => {
    const plan = resolveAppIcon({
      appIcon: 'logo.png',
      iconBackgroundColor: '   ',
      cameraBackground: '#0c1014',
      cameraStroke: '#c9a46a',
    })
    expect(plan).toMatchObject({ kind: 'logo', backgroundColor: DEFAULT_ICON_BACKGROUND })
  })

  it('falls back to the camera icon when the company has no logo', () => {
    for (const appIcon of ['', '   ', null, undefined]) {
      expect(
        resolveAppIcon({
          appIcon,
          iconBackgroundColor: 'not-a-color',
          cameraBackground: '#0c1014',
          cameraStroke: '#c9a46a',
        }),
      ).toEqual({
        kind: 'camera',
        backgroundColor: '#0c1014',
        strokeColor: '#c9a46a',
      })
    }
  })

  it('rejects a logo background that is not a hex color', () => {
    expect(() =>
      resolveAppIcon({
        appIcon: 'public/brand/newland/logo.png',
        iconBackgroundColor: 'charcoal',
        cameraBackground: '#0c1014',
        cameraStroke: '#c9a46a',
      }),
    ).toThrow(/iconBackgroundColor/)
  })

  it('reads Newland as the logo on #11161c', () => {
    const plan = resolveAppIcon({
      appIcon: brand.appIcon,
      iconBackgroundColor: brand.iconBackgroundColor,
      cameraBackground: brand.colors.background,
      cameraStroke: brand.colors.gold,
    })
    expect(plan.kind).toBe('logo')
    if (plan.kind !== 'logo') return
    expect(plan.backgroundColor).toBe('#11161c')
    expect(plan.logoPath).toBe('public/brand/newland/logo.png')
    expect(existsSync(path.join(root, plan.logoPath))).toBe(true)
    expect(brand.iconBackgroundColor).toBe(DEFAULT_ICON_BACKGROUND)
  })
})

describe('logoPlacement', () => {
  it('centers a 560px-wide logo on the 1024 master', () => {
    const place = logoPlacement(1024, LOGO_WIDTH_FRACTION, 341, 304)
    expect(place.drawWidth).toBe(560)
    expect(place.drawHeight).toBe(499)
    expect(place.left).toBe(232)
    expect(place.top).toBe(263)
    expect(place.left + place.drawWidth / 2).toBe(512)
    expect(place.top + place.drawHeight / 2).toBeCloseTo(512.5, 5)
  })

  it('keeps the maskable logo inside the center safe zone', () => {
    const place = logoPlacement(512, MASKABLE_LOGO_WIDTH_FRACTION, 341, 304)
    expect(place.drawWidth / 512).toBeCloseTo(0.45, 2)
    expect(place.left).toBeGreaterThanOrEqual(512 * 0.1)
    expect(place.top).toBeGreaterThanOrEqual(512 * 0.1)
    expect(place.left + place.drawWidth).toBeLessThanOrEqual(512 * 0.9)
    expect(place.top + place.drawHeight).toBeLessThanOrEqual(512 * 0.9)
  })

  it('shrinks a very tall logo so it still fits', () => {
    const place = logoPlacement(100, 0.55, 10, 100)
    expect(place.drawHeight).toBeLessThanOrEqual(100)
    expect(place.drawWidth).toBeLessThanOrEqual(100)
    expect(place.top).toBeGreaterThanOrEqual(0)
    expect(place.left).toBeGreaterThanOrEqual(0)
  })
})

describe('icon links', () => {
  it('bumps the service worker cache and the icon urls together', () => {
    const vite = readFileSync(path.join(root, 'vite.config.ts'), 'utf8')
    const html = readFileSync(path.join(root, 'index.html'), 'utf8')
    expect(vite).toContain(`const iconCacheId = '${ICON_CACHE_ID}'`)
    expect(vite).toContain(`const iconAssetVersion = '${ICON_ASSET_VERSION}'`)
    expect(vite).toContain('cacheId: iconCacheId')
    expect(vite).toContain('pwa-192.png?v=${iconAssetVersion}')
    expect(vite).toContain('pwa-maskable-512.png?v=${iconAssetVersion}')
    expect(html).toContain('favicon.ico?v=__ICON_V__')
    expect(html).toContain('favicon-32.png?v=__ICON_V__')
    expect(html).toContain('apple-touch-icon.png?v=__ICON_V__')
    expect(html).not.toContain('favicon.svg')
    expect(vite).toContain(".replaceAll('__ICON_V__', iconAssetVersion)")
  })

  it('keeps the camera insets that the old icon used', () => {
    expect(CAMERA_PADDING).toBe(0.08)
    expect(CAMERA_MASKABLE_PADDING).toBe(0.28)
  })
})

const SIZES: Array<[string, number]> = [
  ['icon-1024.png', 1024],
  ['pwa-512.png', 512],
  ['pwa-192.png', 192],
  ['pwa-maskable-512.png', 512],
  ['apple-touch-icon.png', 180],
  ['favicon-32.png', 32],
  ['favicon-16.png', 16],
]

function runIcons(args: string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cam-icons-'))
  dirs.push(dir)
  execFileSync(process.execPath, ['--experimental-strip-types', 'scripts/make-icons.mjs', '--out', dir, ...args], {
    cwd: root,
  })
  return dir
}

async function raster(file: string) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height, channels: info.channels }
}

function at(image: Awaited<ReturnType<typeof raster>>, x: number, y: number) {
  const i = (y * image.width + x) * image.channels
  return [image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]]
}

function isColor(pixel: number[], rgb: number[]) {
  return pixel[0] === rgb[0] && pixel[1] === rgb[1] && pixel[2] === rgb[2] && pixel[3] === 255
}

function contentBox(image: Awaited<ReturnType<typeof raster>>, rgb: number[]) {
  let minX = image.width
  let minY = image.height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const pixel = at(image, x, y)
      const different =
        Math.abs(pixel[0] - rgb[0]) > 24 || Math.abs(pixel[1] - rgb[1]) > 24 || Math.abs(pixel[2] - rgb[2]) > 24
      if (!different) continue
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

describe('make-icons', () => {
  it('draws the logo on a full-bleed charcoal square', async () => {
    const dir = runIcons([])
    for (const [name] of SIZES) {
      expect(readFileSync(path.join(dir, name)).equals(readFileSync(path.join(root, 'public', name)))).toBe(true)
    }
    expect(readFileSync(path.join(dir, 'favicon.ico')).equals(readFileSync(path.join(root, 'public/favicon.ico')))).toBe(
      true,
    )
    expect(existsSync(path.join(root, 'public/favicon.svg'))).toBe(false)
    for (const [name, size] of SIZES) {
      const image = await raster(path.join(dir, name))
      expect(image.width).toBe(size)
      expect(image.height).toBe(size)
      expect(isColor(at(image, 0, 0), [0x11, 0x16, 0x1c])).toBe(true)
      expect(isColor(at(image, size - 1, size - 1), [0x11, 0x16, 0x1c])).toBe(true)
    }
    expect(existsSync(path.join(dir, 'favicon.svg'))).toBe(false)
    const ico = readFileSync(path.join(dir, 'favicon.ico'))
    expect(ico.readUInt16LE(0)).toBe(0)
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBe(2)

    const master = await raster(path.join(dir, 'icon-1024.png'))
    const box = contentBox(master, [0x11, 0x16, 0x1c])
    expect(box.width).toBeGreaterThan(540)
    expect(box.width).toBeLessThan(580)
    expect(box.left + box.width / 2).toBeGreaterThan(490)
    expect(box.left + box.width / 2).toBeLessThan(534)
    expect(box.top + box.height / 2).toBeGreaterThan(490)
    expect(box.top + box.height / 2).toBeLessThan(534)
    expect(isColor(at(master, 20, 20), [0x11, 0x16, 0x1c])).toBe(true)

    const any512 = contentBox(await raster(path.join(dir, 'pwa-512.png')), [0x11, 0x16, 0x1c])
    const mask512 = contentBox(await raster(path.join(dir, 'pwa-maskable-512.png')), [0x11, 0x16, 0x1c])
    expect(mask512.width).toBeLessThan(any512.width - 20)
    expect(mask512.left).toBeGreaterThan(any512.left)

    const logo = await raster(path.join(root, 'public/brand/newland/logo.png'))
    let sample: number[] | null = null
    for (let y = 0; y < logo.height && !sample; y += 1) {
      for (let x = 0; x < logo.width; x += 1) {
        const pixel = at(logo, x, y)
        if (pixel[3] > 250 && pixel[2] > pixel[0] + 40 && pixel[2] > 140) {
          sample = pixel
          break
        }
      }
    }
    expect(sample).not.toBeNull()
    let found = false
    for (let y = 0; y < master.height && !found; y += 4) {
      for (let x = 0; x < master.width; x += 4) {
        const pixel = at(master, x, y)
        if (
          sample &&
          Math.abs(pixel[0] - sample[0]) <= 12 &&
          Math.abs(pixel[1] - sample[1]) <= 12 &&
          Math.abs(pixel[2] - sample[2]) <= 12
        ) {
          found = true
          break
        }
      }
    }
    expect(found).toBe(true)
  }, 30000)

  it('draws the gold camera when there is no logo', async () => {
    const dir = runIcons(['--camera'])
    const image = await raster(path.join(dir, 'pwa-512.png'))
    expect(isColor(at(image, 0, 0), [0x0c, 0x10, 0x14])).toBe(true)
    let gold = false
    for (let y = 0; y < image.height && !gold; y += 2) {
      for (let x = 0; x < image.width; x += 2) {
        const pixel = at(image, x, y)
        if (Math.abs(pixel[0] - 0xc9) < 30 && Math.abs(pixel[1] - 0xa4) < 30 && Math.abs(pixel[2] - 0x6a) < 30) {
          gold = true
        }
      }
    }
    expect(gold).toBe(true)
    const svg = readFileSync(path.join(dir, 'favicon.svg'), 'utf8')
    expect(svg).toContain('#0c1014')
    expect(svg).toContain('#c9a46a')
    const mask = await raster(path.join(dir, 'pwa-maskable-512.png'))
    const anyBox = contentBox(image, [0x0c, 0x10, 0x14])
    const maskBox = contentBox(mask, [0x0c, 0x10, 0x14])
    expect(maskBox.width).toBeLessThan(anyBox.width)
  }, 30000)

  it('paints a PREVIEW ribbon without replacing the production icons', async () => {
    const dir = runIcons(['--preview'])
    const master = await raster(path.join(dir, 'icon-1024.png'))
    expect(isColor(at(master, 4, 4), [0x11, 0x16, 0x1c])).toBe(true)
    expect(isColor(at(master, 4, 1020), [0x9a, 0x34, 0x12])).toBe(true)
    expect(readFileSync(path.join(dir, 'pwa-512.png')).equals(readFileSync(path.join(root, 'public', 'pwa-512.png')))).toBe(
      false,
    )
  }, 30000)
})
