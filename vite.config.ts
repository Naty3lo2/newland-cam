import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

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

const manifest = {
  id: '/',
  name: `${appName} — ${companyName}`,
  short_name: appName,
  description,
  start_url: '/',
  scope: '/',
  display: 'standalone' as const,
  orientation: 'portrait' as const,
  background_color: background,
  theme_color: background,
  icons: [
    { src: 'pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'brand-html',
      transformIndexHtml(html: string) {
        return html
          .replaceAll('__APP_NAME__', appName)
          .replaceAll('__DESCRIPTION__', description)
          .replaceAll('__BG__', background)
          .replaceAll('__DEEP__', backgroundDeep)
          .replaceAll('__TEXT__', text)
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
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'pwa-192.png', 'pwa-512.png', 'pwa-maskable-512.png'],
      manifest,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,ico}'],
        navigateFallback: 'index.html',
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { host: '127.0.0.1', port: 4731, strictPort: true },
  preview: { host: '127.0.0.1', port: 4731, strictPort: true },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
