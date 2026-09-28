/**
 * Writes THIRD_PARTY_NOTICES.md: every package whose code ends up in the
 * app's interface, found by building it with Vite and noting each module
 * taken from node_modules, with the package's licence text in full. Electron
 * itself ships its own licences (LICENSE and LICENSES.chromium.html) beside
 * the executable.
 *
 * Also writes build/license.txt, the licence shown by the Windows installer:
 * the same text as LICENSE, with a byte-order mark and Windows line endings,
 * which the installer needs to show the © sign and the lines correctly.
 *
 * Run with `npm run notices` after changing dependencies.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const modules = path.join(root, 'node_modules')

/** The package a module file belongs to, as the folder under node_modules. */
function packageDir(id) {
  const file = id.replace(/^\0/, '').split('?')[0]
  const rel = path.relative(modules, file)
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null
  const parts = rel.split(path.sep)
  // A package nested inside another's node_modules belongs to the innermost one.
  let i = parts.lastIndexOf('node_modules')
  const rest = i >= 0 ? parts.slice(i + 1) : parts
  const base = i >= 0 ? path.join(modules, ...parts.slice(0, i + 1)) : modules
  const name = rest[0]?.startsWith('@') ? rest.slice(0, 2) : rest.slice(0, 1)
  return path.join(base, ...name)
}

const used = new Set()
await build({
  root,
  logLevel: 'warn',
  build: { write: false },
  plugins: [
    {
      name: 'collect-packages',
      generateBundle() {
        for (const id of this.getModuleIds()) {
          const dir = packageDir(id)
          if (dir) used.add(dir)
        }
      },
    },
  ],
})

/**
 * Packages whose published build carries their own dependencies inside it
 * (docx includes JSZip, xml-js and others in its single file): those
 * dependencies are in the app too, though Vite never sees them.
 */
const BUNDLES_ITS_DEPENDENCIES = ['docx']

function addDependencies(dir, from) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    if (dep.startsWith('@types/')) continue
    // Node's own lookup: the package's node_modules, then each folder above it.
    let found = null
    for (let at = dir; at.startsWith(modules); at = path.dirname(at)) {
      const candidate = path.join(at, 'node_modules', dep)
      if (fs.existsSync(path.join(candidate, 'package.json'))) {
        found = candidate
        break
      }
    }
    found ??= fs.existsSync(path.join(modules, dep, 'package.json')) ? path.join(modules, dep) : null
    if (!found || from.has(found)) continue
    from.add(found)
    addDependencies(found, from)
  }
}
for (const name of BUNDLES_ITS_DEPENDENCIES) {
  const dir = path.join(modules, name)
  if (used.has(dir)) addDependencies(dir, used)
}

const LICENCE_FILES = /^(licen[cs]e|copying)(\.(md|txt|markdown))?$/i

/** A package with no licence file often states it at the end of its README, under "License". */
function licenceFromReadme(dir) {
  const readme = fs.readdirSync(dir).find((f) => /^readme(\.(md|markdown|txt))?$/i.test(f))
  if (!readme) return ''
  const lines = fs.readFileSync(path.join(dir, readme), 'utf8').replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex((l) => /^#{1,4}\s*licen[cs]e\b/i.test(l))
  if (start < 0) return ''
  const level = lines[start].match(/^#+/)[0].length
  const end = lines.findIndex((l, i) => i > start && new RegExp(`^#{1,${level}}\\s`).test(l))
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join('\n')
    .trim()
}

const packages = [...used]
  .map((dir) => {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    const licenceFile = fs.readdirSync(dir).find((f) => LICENCE_FILES.test(f))
    const text = licenceFile ? fs.readFileSync(path.join(dir, licenceFile), 'utf8').replace(/\r\n/g, '\n').trim() : licenceFromReadme(dir)
    const licence = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? (pkg.licenses ?? []).map((l) => l.type).join(' OR ')
    const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
    const home = pkg.homepage || (repo ? repo.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://') : '')
    return { name: pkg.name, version: pkg.version, licence: licence || 'See the licence text', home, text }
  })
  // Packages with no code of their own in the app (types only) have nothing to declare.
  .filter((p) => p.name && !p.name.startsWith('@types/'))
  .sort((a, b) => a.name.localeCompare(b.name))

const lines = [
  '# Third-Party Notices',
  '',
  'FreedomResearchNotes is Copyright © 2026 Shahid Zafar (freedomsoft.uk) and is licensed under the PolyForm Strict License 1.0.0 (see LICENSE).',
  '',
  'It includes the open-source software listed below, each under its own licence, whose terms are set out in full. The Electron runtime, which includes Chromium and Node.js, ships its own licences in the files LICENSE and LICENSES.chromium.html beside the application.',
  '',
  '## Summary',
  '',
  ...packages.map((p) => `- ${p.name} ${p.version}: ${p.licence}${p.home ? ` (${p.home})` : ''}`),
  '',
  '## Licence texts',
  '',
]
for (const p of packages) {
  lines.push(`### ${p.name} ${p.version}`, '', `Licence: ${p.licence}`, '')
  if (p.text) lines.push('```', p.text, '```', '')
  else lines.push('The package does not include a separate licence file; its licence is named above.', '')
}
fs.writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), lines.join('\n'))
console.log(`THIRD_PARTY_NOTICES.md: ${packages.length} packages`)

const licence = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')
fs.mkdirSync(path.join(root, 'build'), { recursive: true })
fs.writeFileSync(path.join(root, 'build', 'license.txt'), `﻿${licence}`)
console.log('build/license.txt written')
