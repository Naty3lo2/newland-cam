import { execFileSync, execSync } from 'node:child_process'
import { cpSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import { pwaIdentity } from './src/config/previewIdentity.ts'

const brandSource = readFileSync(new URL('./src/config/brand.ts', import.meta.url), 'utf8')

function brandField(name: string): string {
  const match = brandSource.match(new RegExp(`\\b${name}:\\s*'([^']*)'`))
  if (!match?.[1]) throw new Error(`brand.ts is missing ${name}`)
  return match[1]
}

const appName = brandField('appName')
const companyName = brandField('companyName')
const description = brandField('description')
const background = brandField('background')
const backgroundDeep = brandField('backgroundDeep')
const text = brandField('text')

// Keep these in sync with ICON_CACHE_ID and ICON_ASSET_VERSION in src/config/appIcon.ts.
// The new precache name makes phones drop the old icons. An iPhone Home Screen
// icon still stays until someone deletes it and adds it again from Safari.
const iconCacheId = 'newland-cam-icons-2'
const iconAssetVersion = '2'

/**
 * Production is GitHub Pages at https://naty3lo2.github.io/newland-cam/.
 * `npm run dev` stays at the site root so http://localhost:4731/ keeps working.
 */
function siteBase(mode: string): string {
  return mode === 'production' ? '/newland-cam/' : '/'
}

function appBuild(): string {
  const fromEnv = process.env.VITE_APP_BUILD || process.env.GITHUB_SHA
  if (fromEnv) return fromEnv.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'dev'
  }
}

function previewIconPlugin(): Plugin {
  return {
    name: 'preview-icons',
    apply: 'build',
    writeBundle(output) {
      const outDir = output.dir ? path.resolve(output.dir) : path.resolve('dist')
      const staged = path.resolve('preview-icons')
      execFileSync(
        process.execPath,
        ['--experimental-strip-types', 'scripts/make-icons.mjs', '--preview', '--out', staged],
        { stdio: 'inherit' },
      )
      cpSync(staged, outDir, { recursive: true })
    },
  }
}

export default defineConfig(({ mode }) => {
  const base = siteBase(mode)
  const env = mode === 'preview' ? loadEnv(mode, process.cwd(), '') : {}
  const identity = pwaIdentity({
    mode,
    production: {
      base,
      cacheId: iconCacheId,
      manifestId: base,
      manifestName: `${appName} — ${companyName}`,
      manifestShortName: appName,
      themeColor: background,
      iconVersion: iconAssetVersion,
      appTitle: appName,
      storageKey: brandField('storageKey'),
    },
    env: {
      appName: env.VITE_PREVIEW_APP_NAME,
      storageKey: env.VITE_PREVIEW_STORAGE_KEY,
      themeColor: env.VITE_PREVIEW_THEME_COLOR,
    },
  })
  if (mode === 'preview' && identity.base !== '/') {
    throw new Error('Preview builds must use site root /')
  }
  const manifest = {
    id: base,
    name: `${appName} — ${companyName}`,
    short_name: appName,
    description,
    start_url: base,
    scope: base,
    display: 'standalone' as const,
    orientation: 'portrait' as const,
    background_color: background,
    theme_color: background,
    icons: [
      { src: `${base}pwa-192.png?v=${iconAssetVersion}`, sizes: '192x192', type: 'image/png', purpose: 'any' as const },
      { src: `${base}pwa-512.png?v=${iconAssetVersion}`, sizes: '512x512', type: 'image/png', purpose: 'any' as const },
      {
        src: `${base}pwa-maskable-512.png?v=${iconAssetVersion}`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable' as const,
      },
    ],
  }
  if (mode === 'preview') {
    manifest.id = identity.manifestId
    manifest.name = identity.manifestName
    manifest.short_name = identity.manifestShortName
    manifest.theme_color = identity.themeColor
    for (const icon of manifest.icons) {
      icon.src = icon.src.replaceAll(`v=${iconAssetVersion}`, `v=${identity.iconVersion}`)
    }
  }
  const workbox = {
    cacheId: iconCacheId,
    cleanupOutdatedCaches: true,
    skipWaiting: true,
    clientsClaim: true,
    globPatterns: ['**/*.{js,css,html,svg,png,jpg,jpeg,webp,webmanifest,ico}'],
    navigateFallback: 'index.html',
  }
  if (mode === 'preview') workbox.cacheId = identity.cacheId

  return {
    base,
    define: {
      __APP_BUILD__: JSON.stringify(appBuild()),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'brand-html',
        transformIndexHtml(html: string) {
          const rendered = html
            .replaceAll('__APP_NAME__', identity.appTitle)
            .replaceAll('__DESCRIPTION__', description)
            .replaceAll('__BG__', background)
            .replaceAll('__THEME__', identity.themeColor)
            .replaceAll('__DEEP__', backgroundDeep)
            .replaceAll('__TEXT__', text)
            .replaceAll('__ICON_V__', iconAssetVersion)
          if (mode !== 'preview') return rendered
          return rendered.replaceAll(`?v=${iconAssetVersion}`, `?v=${identity.iconVersion}`)
        },
        configureServer(server) {
          server.middlewares.use('/manifest.webmanifest', (_req, res, next) => {
            const url = _req.url ?? ''
            if (url !== '/' && url !== '') {
              next()
              return
            }
            res.setHeader('Content-Type', 'application/manifest+json')
            res.end(JSON.stringify(manifest))
          })
        },
      },
      ...(mode === 'preview' ? [previewIconPlugin()] : []),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        base,
        scope: base,
        includeAssets: [
          'favicon.ico',
          'favicon-32.png',
          'favicon-16.png',
          'apple-touch-icon.png',
          'pwa-192.png',
          'pwa-512.png',
          'pwa-maskable-512.png',
        ],
        manifest,
        workbox,
        devOptions: { enabled: false },
      }),
    ],
    server: { host: '127.0.0.1', port: 4731, strictPort: true },
    preview: { host: '127.0.0.1', port: 4731, strictPort: true },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
  }
})
