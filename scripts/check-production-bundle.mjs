/**
 * Builds the production site into dist-production-guard and fails if the
 * preview fault-injection marker was bundled. CI runs this after `npm run build`.
 * The allowlist placeholder is only for this guard build. deploy.yml still
 * refuses to publish when VITE_ALLOWED_EMAILS is empty.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

export const FAULT_INJECTION_MARKER = 'CUB3D_PREVIEW_FAULT_INJECTION_v1'
const outDir = 'dist-production-guard'

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) walk(full, files)
    else files.push(full)
  }
  return files
}

export function markerHits(dir, marker = FAULT_INJECTION_MARKER) {
  const needle = Buffer.from(marker)
  const hits = []
  for (const file of walk(dir)) {
    const bytes = readFileSync(file)
    if (bytes.includes(needle)) hits.push(file)
  }
  return hits
}

function buildProduction() {
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'production', '--outDir', outDir], {
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_APP_ENV: 'production',
      VITE_ALLOWED_EMAILS: process.env.VITE_ALLOWED_EMAILS || 'person@example.com',
    },
  })
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('check-production-bundle.mjs')
if (invokedDirectly) {
  buildProduction()
  const files = walk(outDir)
  const scripts = files.filter((file) => file.endsWith('.js'))
  if (scripts.length === 0) {
    console.error(`No JavaScript in ${outDir}. The production build did not produce a bundle.`)
    process.exit(1)
  }
  const hits = markerHits(outDir)
  if (hits.length > 0) {
    console.error(`Fault-injection marker ${FAULT_INJECTION_MARKER} is in the production build:`)
    for (const hit of hits) console.error(`  ${hit}`)
    process.exit(1)
  }
  console.log(`Production bundle has no ${FAULT_INJECTION_MARKER} (${scripts.length} JavaScript files scanned).`)
}
