/**
 * Build the Home Screen icons from src/config/brand.ts.
 *
 * A logo is centered on a solid square and resized with Lanczos.
 * The square is not pre-rounded. A blank appIcon draws the gold camera.
 *
 *   npm run icons
 *   npm run icons -- --camera
 *   npm run icons -- --preview --out preview-icons
 *   npm run icons -- --mocks /tmp/icon-mocks
 *
 * `--preview` paints a PREVIEW ribbon on the icons. It does not replace public/.
 *
 * iPhones keep the old Home Screen icon until it is deleted and added again in Safari.
 */

import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { brand } from '../src/config/brand.ts'
import {
  CAMERA_MASKABLE_PADDING,
  CAMERA_PADDING,
  logoPlacement,
  resolveAppIcon,
} from '../src/config/appIcon.ts'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

sharp.cache(false)

const ICON_FILES = [
  { name: 'icon-1024.png', size: 1024, maskable: false },
  { name: 'pwa-512.png', size: 512, maskable: false },
  { name: 'pwa-192.png', size: 192, maskable: false },
  { name: 'pwa-maskable-512.png', size: 512, maskable: true },
  { name: 'apple-touch-icon.png', size: 180, maskable: false },
  { name: 'favicon-32.png', size: 32, maskable: false },
  { name: 'favicon-16.png', size: 16, maskable: false },
]

function option(name) {
  const index = process.argv.indexOf(name)
  if (index < 0) return null
  const value = process.argv[index + 1]
  if (!value || value.startsWith('--')) {
    throw new Error(`${name} needs a value`)
  }
  return value
}

function resolveLogo(root, logoPath) {
  const direct = path.resolve(root, logoPath)
  if (existsSync(direct)) return direct
  const underPublic = path.resolve(root, 'public', logoPath)
  if (existsSync(underPublic)) return underPublic
  throw new Error(`appIcon file not found: ${logoPath}`)
}

export async function opaqueBounds(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * channels + (channels - 1)]
      if (alpha === 0) continue
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) throw new Error('logo has no visible pixels')
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

async function renderLogo(logoPath, size, fraction, background) {
  const bounds = await opaqueBounds(logoPath)
  const place = logoPlacement(size, fraction, bounds.width, bounds.height)
  if (
    place.left < 0 ||
    place.top < 0 ||
    place.left + place.drawWidth > size ||
    place.top + place.drawHeight > size
  ) {
    throw new Error(`logo does not fit on the ${size}px icon`)
  }
  const resized = await sharp(logoPath)
    .extract(bounds)
    .resize(place.drawWidth, place.drawHeight, {
      kernel: sharp.kernel.lanczos3,
      fit: 'fill',
    })
    .png()
    .toBuffer()
  return sharp({
    create: { width: size, height: size, channels: 4, background },
  })
    .composite([{ input: resized, left: place.left, top: place.top }])
    .flatten({ background })
    .png()
    .toBuffer()
}

function round1(value) {
  return Math.round(value * 10) / 10
}

function cameraSvg(size, padding, background, stroke) {
  const scale = (size / 108) * (1 - padding)
  const cx = size / 2
  const cy = size / 2 + 2 * scale
  const bodyW = 46 * scale
  const bodyH = 32 * scale
  const x0 = cx - bodyW / 2
  const y0 = cy - bodyH / 2
  const strokeWidth = Math.max(2, Math.round(3.2 * scale))
  const bumpW = 16 * scale
  const bumpH = 7 * scale
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${background}"/>
  <g fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round">
    <rect x="${round1(x0)}" y="${round1(y0)}" width="${round1(bodyW)}" height="${round1(bodyH)}" rx="${round1(7 * scale)}"/>
    <circle cx="${round1(cx)}" cy="${round1(cy + scale)}" r="${round1(9.5 * scale)}"/>
    <rect x="${round1(cx - bumpW / 2)}" y="${round1(y0 - bumpH + scale)}" width="${round1(bumpW)}" height="${round1(bumpH)}" rx="${round1(2 * scale)}"/>
  </g>
</svg>`
}

function cameraFaviconSvg(background, stroke) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="${background}"/>
  <g fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">
    <rect x="16" y="24" width="32" height="22" rx="4"/>
    <circle cx="32" cy="35" r="6"/>
    <path d="M26 24v-2.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2V24"/>
  </g>
</svg>
`
}

async function renderCamera(size, padding, background, stroke) {
  return sharp(Buffer.from(cameraSvg(size, padding, background, stroke)))
    .resize(size, size, { kernel: sharp.kernel.lanczos3 })
    .flatten({ background })
    .png()
    .toBuffer()
}

function faviconIco(png16, png32) {
  const images = [
    { size: 16, png: png16 },
    { size: 32, png: png32 },
  ]
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const entries = Buffer.alloc(16 * images.length)
  let offset = 6 + entries.length
  images.forEach((image, index) => {
    const at = index * 16
    entries.writeUInt8(image.size, at)
    entries.writeUInt8(image.size, at + 1)
    entries.writeUInt16LE(1, at + 4)
    entries.writeUInt16LE(32, at + 6)
    entries.writeUInt32LE(image.png.length, at + 8)
    entries.writeUInt32LE(offset, at + 12)
    offset += image.png.length
  })
  return Buffer.concat([header, entries, ...images.map((image) => image.png)])
}

async function stampPreviewRibbon(png, size) {
  const band = Math.max(8, Math.round(size * 0.22))
  const font = Math.max(6, Math.round(band * 0.62))
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <rect x="0" y="${size - band}" width="${size}" height="${band}" fill="#9a3412"/>
      <text x="${size / 2}" y="${size - band / 2}" text-anchor="middle" dominant-baseline="central"
        fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="${font}" font-weight="700">PREVIEW</text>
    </svg>`,
  )
  return sharp(png).composite([{ input: svg, top: 0, left: 0 }]).png().toBuffer()
}

export async function buildIcons({ plan, outDir, root, preview = false }) {
  await mkdir(outDir, { recursive: true })
  const pngs = new Map()
  for (const file of ICON_FILES) {
    let png =
      plan.kind === 'logo'
        ? await renderLogo(
            resolveLogo(root, plan.logoPath),
            file.size,
            file.maskable ? plan.maskableLogoWidthFraction : plan.logoWidthFraction,
            plan.backgroundColor,
          )
        : await renderCamera(
            file.size,
            file.maskable ? CAMERA_MASKABLE_PADDING : CAMERA_PADDING,
            plan.backgroundColor,
            plan.strokeColor,
          )
    if (preview) png = await stampPreviewRibbon(png, file.size)
    pngs.set(file.name, png)
    await writeFile(path.join(outDir, file.name), png)
  }
  await writeFile(
    path.join(outDir, 'favicon.ico'),
    faviconIco(pngs.get('favicon-16.png'), pngs.get('favicon-32.png')),
  )
  const svgPath = path.join(outDir, 'favicon.svg')
  if (plan.kind === 'camera') {
    await writeFile(svgPath, cameraFaviconSvg(plan.backgroundColor, plan.strokeColor))
  } else {
    await rm(svgPath, { force: true })
  }
}

function iosMask(size) {
  const radius = Math.round(size * 0.2237)
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#fff"/>
    </svg>`,
  )
}

async function writeRoundedMock(masterPath, iconPx, canvas, outFile) {
  const rounded = await sharp(masterPath)
    .resize(iconPx, iconPx, { kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .composite([{ input: iosMask(iconPx), blend: 'dest-in' }])
    .png()
    .toBuffer()
  const offset = Math.round((canvas - iconPx) / 2)
  await sharp({
    create: { width: canvas, height: canvas, channels: 3, background: '#e4e4ea' },
  })
    .composite([{ input: rounded, left: offset, top: offset }])
    .png()
    .toFile(outFile)
}

export async function writeIosMocks(masterPath, dir) {
  await mkdir(dir, { recursive: true })
  await sharp(masterPath).png().toFile(path.join(dir, 'icon_1024.png'))
  await writeRoundedMock(masterPath, 1024, 1184, path.join(dir, 'icon_ios_large.png'))
  await writeRoundedMock(masterPath, 60, 96, path.join(dir, 'icon_ios_60.png'))
}

function planFromBrand(forceCamera) {
  if (forceCamera) {
    return resolveAppIcon({
      appIcon: '',
      cameraBackground: brand.colors.background,
      cameraStroke: brand.colors.gold,
    })
  }
  return resolveAppIcon({
    appIcon: brand.appIcon,
    iconBackgroundColor: brand.iconBackgroundColor,
    cameraBackground: brand.colors.background,
    cameraStroke: brand.colors.gold,
  })
}

async function main() {
  const outDir = path.resolve(option('--out') ?? path.join(repoRoot, 'public'))
  const mocks = option('--mocks')
  const plan = planFromBrand(process.argv.includes('--camera'))
  const preview = process.argv.includes('--preview')
  await buildIcons({ plan, outDir, root: repoRoot, preview })
  if (mocks) await writeIosMocks(path.join(outDir, 'icon-1024.png'), path.resolve(mocks))
  if (plan.kind === 'logo') {
    console.log(`logo icon ${plan.logoPath} on ${plan.backgroundColor}`)
  } else {
    console.log(`camera icon on ${plan.backgroundColor}`)
  }
  console.log(`wrote icons to ${outDir}`)
  console.log('iPhones keep the old Home Screen icon. Delete it, then add the site again from Safari.')
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href

if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
