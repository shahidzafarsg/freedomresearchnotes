/**
 * Publishes a release: the installers built by the Build workflow of this
 * (private) repository go into a release of the public downloads repository,
 * with a SHA256SUMS.txt beside them and the notes from release-notes/.
 *
 *   node scripts/publish.mjs            the latest successful build of v<version>
 *   node scripts/publish.mjs <run id>   a particular workflow run
 *
 * Needs the GitHub CLI (gh), signed in with access to both repositories.
 * Publishing again replaces the files of an existing release.
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SOURCE = 'shahidzafarsg/freedomresearchnotes'
const DOWNLOADS = 'shahidzafarsg/freedomresearchnotes-releases'
const ARTIFACTS = ['freedomresearchnotes-windows', 'freedomresearchnotes-mac']

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const tag = `v${version}`
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

// 1. The workflow run.
let run = process.argv[2]
if (!run) {
  const runs = JSON.parse(gh('run', 'list', '-R', SOURCE, '--workflow', 'build.yml', '--limit', '30', '--json', 'databaseId,headBranch,conclusion,createdAt'))
  const match = runs.find((r) => r.headBranch === tag && r.conclusion === 'success')
  if (!match) {
    console.error(`No successful build of ${tag} was found. Push the tag and let the Build workflow finish first.`)
    process.exit(1)
  }
  run = String(match.databaseId)
}
console.log(`Publishing ${tag} from workflow run ${run}`)

// 2. Its installers.
const dir = path.join(root, 'release', 'publish')
fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(dir, { recursive: true })
gh('run', 'download', run, '-R', SOURCE, '-D', dir, ...ARTIFACTS.flatMap((a) => ['-n', a]))
const files = fs
  .readdirSync(dir, { recursive: true })
  .map((f) => path.join(dir, String(f)))
  .filter((f) => fs.statSync(f).isFile() && /\.(exe|dmg|zip)$/i.test(f))
  .sort()
if (!files.length) {
  console.error('The workflow run has no installers.')
  process.exit(1)
}
const flat = files.map((f) => {
  const to = path.join(dir, path.basename(f))
  if (to !== f) fs.renameSync(f, to)
  return to
})

// 3. Checksums, so a download can be checked.
const sums = flat.map((f) => `${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}  ${path.basename(f)}`).join('\n')
const sumsFile = path.join(dir, 'SHA256SUMS.txt')
fs.writeFileSync(sumsFile, `${sums}\n`)
for (const f of flat) console.log(`  ${path.basename(f)}  ${(fs.statSync(f).size / 1048576).toFixed(1)} MB`)

// 4. The release.
const notesFile = path.join(root, 'release-notes', `${tag}.md`)
if (!fs.existsSync(notesFile)) {
  console.error(`Write the release notes first: release-notes/${tag}.md`)
  process.exit(1)
}
const assets = [...flat, sumsFile]
let exists = true
try {
  execFileSync('gh', ['release', 'view', tag, '-R', DOWNLOADS, '--json', 'tagName'], { stdio: 'ignore' })
} catch {
  exists = false
}
if (exists) {
  gh('release', 'edit', tag, '-R', DOWNLOADS, '--notes-file', notesFile)
  gh('release', 'upload', tag, '-R', DOWNLOADS, '--clobber', ...assets)
} else {
  gh('release', 'create', tag, '-R', DOWNLOADS, '--title', `FreedomResearchNotes ${version}`, '--notes-file', notesFile, '--latest', ...assets)
}
console.log(`Published: https://github.com/${DOWNLOADS}/releases/tag/${tag}`)
