/**
 * Fails when the preview or CI workflow could print a secret or publish GitHub Pages.
 * deploy.yml is the production publisher. This script does not read it, and it must not
 * be changed to allow the preview workflow the same permissions.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

export const GUARDED_WORKFLOWS = ['.github/workflows/ci.yml', '.github/workflows/preview.yml']

const FORBIDDEN = [
  [/pull_request_target/, 'uses pull_request_target'],
  [/pages:\s*write/, 'asks for pages: write'],
  [/id-token\s*:/, 'asks for id-token'],
  [/contents:\s*write/, 'asks for contents: write'],
  [/actions\/deploy-pages/, 'deploys GitHub Pages'],
  [/actions\/upload-pages-artifact/, 'uploads a GitHub Pages artifact'],
  [/actions\/configure-pages/, 'configures GitHub Pages'],
  [/github-pages/, 'uses the github-pages environment'],
  [/set -x/, 'traces commands and can print a secret'],
]

function codeLines(text) {
  return text.split('\n').map((line) => (line.trim().startsWith('#') ? '' : line))
}

function lineProblem(line) {
  if (!/echo\b/.test(line)) return null
  if (/secrets\.[A-Za-z0-9_]+/.test(line) || /CLOUDFLARE_API_TOKEN/.test(line)) {
    return 'echoes a secret'
  }
  return null
}

export function workflowProblems(files) {
  const problems = []
  for (const file of files) {
    const lines = codeLines(file.text)
    const code = lines.join('\n')
    lines.forEach((line, index) => {
      if (!line) return
      const where = `${file.name}:${index + 1}`
      const echoed = lineProblem(line)
      if (echoed) problems.push(`${where} ${echoed}`)
      for (const [pattern, reason] of FORBIDDEN) {
        if (pattern.test(line)) problems.push(`${where} ${reason}`)
      }
    })
    if (file.name.endsWith('ci.yml')) {
      if (!code.includes('pull_request:')) problems.push(`${file.name} must run on pull_request`)
      if (/secrets\.[A-Za-z0-9_]+/.test(code)) problems.push(`${file.name} must not reference secrets`)
      if (!code.includes('contents: read')) problems.push(`${file.name} must set contents: read`)
    }
    if (file.name.endsWith('preview.yml')) {
      if (!code.includes('workflow_dispatch:')) problems.push(`${file.name} must be workflow_dispatch only`)
      if (/^\s*push:/m.test(code)) problems.push(`${file.name} must not run on push`)
      if (!code.includes('contents: read')) problems.push(`${file.name} must set contents: read`)
      if (!code.includes('--branch main')) problems.push(`${file.name} must deploy with --branch main`)
      if (!code.includes('vars.CLOUDFLARE_PROJECT_NAME')) {
        problems.push(`${file.name} must take the project name from CLOUDFLARE_PROJECT_NAME`)
      }
      if (code.includes('cubd-cam-preview')) {
        problems.push(`${file.name} must not hardcode the Cloudflare project name`)
      }
      const secretUses = code.match(/secrets\.[A-Z0-9_]+/g) ?? []
      if (secretUses.length !== 1 || secretUses[0] !== 'secrets.CLOUDFLARE_API_TOKEN') {
        problems.push(`${file.name} may reference only secrets.CLOUDFLARE_API_TOKEN`)
      }
      if (!/apiToken:\s*\$\{\{\s*secrets\.CLOUDFLARE_API_TOKEN\s*\}\}/.test(code)) {
        problems.push(`${file.name} must pass the token only as the wrangler apiToken`)
      }
      const checkouts = code.match(/actions\/checkout/g) ?? []
      if (checkouts.length !== 1) problems.push(`${file.name} must check out code only in the build job`)
      const installs = code.match(/npm ci/g) ?? []
      if (installs.length !== 1) problems.push(`${file.name} must install dependencies only in the build job`)
      if (!code.includes('group: preview')) problems.push(`${file.name} must use the concurrency group preview`)
    }
  }
  return problems
}

function readGuarded() {
  return GUARDED_WORKFLOWS.map((name) => ({ name, text: readFileSync(name, 'utf8') }))
}

function filesFromArgs(args) {
  if (args.length === 0) return readGuarded()
  return args.map((file) => {
    const base = path.basename(file)
    const name = base.includes('ci') ? '.github/workflows/ci.yml' : '.github/workflows/preview.yml'
    return { name, text: readFileSync(file, 'utf8') }
  })
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('check-workflows.mjs')
if (invokedDirectly) {
  const problems = workflowProblems(filesFromArgs(process.argv.slice(2)))
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem)
    process.exit(1)
  }
  console.log('Workflows do not print secrets and cannot publish GitHub Pages.')
}
