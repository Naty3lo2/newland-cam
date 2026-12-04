import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '../..')
const marker = 'CUB3D_PREVIEW_FAULT_INJECTION_v1'

function runGuard(args: string[]): { status: number; stderr: string } {
  try {
    execFileSync(process.execPath, ['scripts/check-workflows.mjs', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { status: 0, stderr: '' }
  } catch (error) {
    const failed = error as { status?: number; stderr?: string }
    return { status: failed.status ?? 1, stderr: failed.stderr ?? '' }
  }
}

describe('workflow guard', () => {
  it('accepts the CI and preview workflows', () => {
    expect(runGuard([]).status).toBe(0)
  })

  it('rejects a workflow that prints a secret or publishes GitHub Pages', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cam-workflow-'))
    const file = path.join(dir, 'preview.yml')
    writeFileSync(
      file,
      `
on:
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: preview
jobs:
  build:
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: echo \${{ secrets.CLOUDFLARE_API_TOKEN }}
  deploy:
    environment: github-pages
    steps:
      - uses: actions/deploy-pages@v4
      - uses: cloudflare/wrangler-action@v4
        with:
          apiToken: \${{ secrets.OTHER_TOKEN }}
          command: pages deploy dist --project-name cubd-cam-preview
`,
    )
    try {
      const result = runGuard([file])
      expect(result.status).not.toBe(0)
      expect(result.stderr).toMatch(/echoes a secret/)
      expect(result.stderr).toMatch(/pages: write/)
      expect(result.stderr).toMatch(/github-pages/)
      expect(result.stderr).toMatch(/deploys GitHub Pages/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('looks for the same marker the fault-injection module exports', () => {
    const source = readFileSync(path.join(root, 'src/lib/faultInjection.ts'), 'utf8')
    const script = readFileSync(path.join(root, 'scripts/check-production-bundle.mjs'), 'utf8')
    expect(source).toContain(marker)
    expect(script).toContain(marker)
    expect(readFileSync(path.join(root, 'src/lib/drive.ts'), 'utf8')).not.toContain(marker)
    expect(readFileSync(path.join(root, 'src/lib/uploadTransport.ts'), 'utf8')).not.toContain(marker)
    expect(readFileSync(path.join(root, 'src/lib/uploadTransfer.ts'), 'utf8')).toContain('consultUploadTransport')
    expect(readFileSync(path.join(root, 'src/lib/drive.ts'), 'utf8')).not.toContain('consultUploadTransport')
    expect(readFileSync(path.join(root, 'src/lib/drive.ts'), 'utf8')).toMatch(/Folders are not deleted from the app/)
  })
})
