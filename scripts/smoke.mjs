/**
 * Smoke test for a packaged build, run by the release workflow and by hand.
 *
 *   SMOKE_EXE=<path to the packaged executable> node scripts/smoke.mjs
 *
 * Without SMOKE_EXE it tests the source tree (after `npm run build`).
 *
 * It copies the sample project, launches the app on its project file the way
 * a double-click does, and checks that the project and its paper open with
 * their notes, that a passage becomes a highlighted note with its page,
 * paragraph and picture, that a note leads back to its place, that the
 * search finds words in notes and documents, that notes are saved to disk,
 * and that every export format is written. Screenshots go to
 * scripts/.smoke/<platform>-<arch>/. Exits non-zero on any failure.
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SELECT_PHRASE, connect, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')
const exe = process.env.SMOKE_EXE
if (exe && !fs.existsSync(exe)) {
  console.error(`SMOKE_EXE not found: ${exe}`)
  process.exit(1)
}

const shots = path.join(here, '.smoke', `${process.platform}-${process.arch}`)
fs.rmSync(shots, { recursive: true, force: true })
fs.mkdirSync(shots, { recursive: true })
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'frn-smoke-'))
const projectDir = path.join(work, 'Sample Project')
fs.cpSync(path.join(root, 'resources', 'sample', 'Sample Project'), projectDir, { recursive: true })
const projectFile = path.join(projectDir, 'Sample Project.frnotes')
const exports = path.join(work, 'exports')
fs.mkdirSync(exports)
const PORT = 9347

// -- the application ----------------------------------------------------------

const env = { ...process.env, FRN_USER_DATA: path.join(work, 'profile'), FRN_TEST_EXPORTS: exports }
delete env.ELECTRON_RUN_AS_NODE
const command = exe ?? (await import('electron')).default
const args = [...(exe ? [] : ['.']), `--remote-debugging-port=${PORT}`, projectFile]
const app = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
app.stdout.on('data', (d) => process.stdout.write(`[app] ${d}`))
app.stderr.on('data', (d) => {
  if (!/DevTools listening|GPU|gpu_|Autofill|dbus/i.test(String(d))) process.stdout.write(`[app] ${d}`)
})

/** Windows: the window has to appear by itself, before any debugger connects. */
async function windowAppears(ms = 20000) {
  if (process.platform !== 'win32') return null
  for (let t = 0; t < ms; t += 500) {
    try {
      const out = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${app.pid}).MainWindowHandle`], { encoding: 'utf8' }).trim()
      if (out && out !== '0') return t
    } catch {
      /* not started yet */
    }
    await sleep(500)
  }
  return false
}

const results = {}
const check = (name, ok, detail) => {
  results[name] = { ok: !!ok, detail }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`)
}

const windowShown = exe ? await windowAppears() : null
const c = await connect(PORT, (t) => t.type === 'page' && t.url.startsWith('app://'))
const shot = (name) => c.screenshot(path.join(shots, `${name}.png`))
const F = 'window.__frn'
const J = JSON.stringify
const state = (expr) => c.evaluate(`(() => { const p = ${F}.store.getProject(); const u = ${F}.ui.useUi.getState(); return ${expr} })()`)

try {
  if (windowShown !== null) check('window appears by itself', windowShown !== false, windowShown === false ? 'no window within 20 s' : `within ${windowShown} ms`)

  // 1. The project file on the command line is the project on screen.
  await c.until('the project to open', () => c.evaluate(`${F}.store.getProject().manifest?.name === 'Sample Project'`), 60000)
  check('opens the project it was launched on', true, await state('p.manifestPath'))
  const groups = await c.evaluate(`[...document.querySelectorAll('.rb-label')].map((d) => d.textContent.trim())`)
  check('ribbon groups', ['Project', 'Import', 'Annotate', 'Notes', 'Export'].every((g) => groups.includes(g)), groups)
  if (process.platform !== 'darwin') {
    const menus = await c.evaluate(`[...document.querySelectorAll('[data-menu-trigger]')].map((b) => b.textContent.trim())`)
    check('menus', ['File', 'Edit', 'Insert', 'Annotate', 'View', 'Help'].every((m) => menus.includes(m)), menus)
  }

  // 2. The paper, with its notes beside it.
  const itemId = await state(`p.manifest.items.find((i) => i.type === 'pdf').id`)
  await c.evaluate(`${F}.actions.selectItem(${J(itemId)})`)
  await c.until('the paper to render', () => c.evaluate(`document.querySelectorAll('.page[data-page-number="1"] .textLayer span').length > 20`), 60000)
  await sleep(800)
  check('the PDF opens with its pages', (await state('u.viewer.pages')) === 3, await state('u.viewer'))
  const cards = await c.evaluate(`document.querySelectorAll('.note-card').length`)
  check('the notes of the paper are listed', cards === 9, cards)
  await shot('01-paper')

  // 3. A passage selected and added: highlighted, with its page, paragraph, section and picture.
  await c.evaluate(SELECT_PHRASE)
  await c.evaluate(`${F}.ui.updateSettings({ focusCommentOnAdd: false })`)
  const phrase = 'Spacing is thought to help because each session requires the learner to reconstruct what was partly forgotten'
  check('a passage can be selected', (await c.evaluate(`window.__selectPhrase(1, ${J(phrase)})`)) === 'ok')
  const before = await state(`p.notes[${J(itemId)}].entries.length`)
  await c.evaluate(`${F}.viewerBus.get().applySelection('highlightNote')`)
  await c.until('the new note', async () => (await state(`p.notes[${J(itemId)}].entries.length`)) > before)
  await c.until('its picture', () => state(`!!p.notes[${J(itemId)}].entries.at(-1).screenshot`), 20000)
  const made = await state(`p.notes[${J(itemId)}].entries.at(-1)`)
  const a = made.anchor ?? {}
  check('the note keeps its printed page, paragraph and section', a.page === 1 && a.pageLabel === '45' && a.paragraph > 0 && /Introduction/.test(a.section ?? ''), a)
  check('the quote is the passage', made.quote === phrase, made.quote)
  check('the picture of the place is saved', fs.existsSync(path.join(projectDir, made.screenshot)), made.screenshot)
  await sleep(500)
  await shot('02-new-note')

  // 4. From a note to its place, and back.
  const target = await state(`p.notes[${J(itemId)}].entries.find((e) => e.anchor?.page === 3 && e.kind === 'text')`)
  await c.evaluate(`${F}.ui.requestNavigate(${J(itemId)}, ${J(target.id)})`)
  await c.until('page 3', async () => (await state('u.viewer.page')) === 3, 10000)
  check('a note shows its place in the document', true)
  await c.evaluate(`${F}.runCommand('goToNotes')`)
  await sleep(600)
  check('the place shows its notes', !!(await state('u.activeEntryId')), await state('u.activeEntryId'))
  await shot('03-place')

  // 5. The search finds words in notes and in the text of documents (once they have been read).
  let search = ''
  for (let t = 0; t < 60 && !/IN THE DOCUMENTS/i.test(search); t++) {
    search = await c.evaluate(`(async () => {
      ${F}.ui.useUi.setState({ searchOpen: true })
      await new Promise((r) => setTimeout(r, 200))
      const input = document.querySelector('input[aria-label="Search notes and documents"]')
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      set.call(input, '')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      set.call(input, 'spaced retrieval')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 800))
      return document.querySelector('.menu')?.innerText ?? ''
    })()`)
  }
  check('the search finds notes and pages', /NOTES/i.test(search) && /IN THE DOCUMENTS/i.test(search) && /p\. 46/.test(search), search.slice(0, 160))
  await shot('04-search')
  await c.evaluate(`${F}.ui.useUi.setState({ searchOpen: false })`)

  // 6. Notes are written to disk.
  await c.evaluate(`${F}.store.saveNow()`)
  const notesFile = path.join(projectDir, await state(`p.manifest.items.find((i) => i.id === ${J(itemId)}).notesFile`))
  const onDisk = JSON.parse(fs.readFileSync(notesFile, 'utf8'))
  check('notes are saved to the project folder', onDisk.entries.some((e) => e.quote === phrase), onDisk.entries.length)

  // 7. Every export format.
  const written = await c.evaluate(`(async () => {
    const E = ${F}.exporter
    const out = {}
    for (const f of ['docx', 'html', 'markdown', 'bibtex']) out[f] = await E.runExport({ kind: 'project' }, f, E.DEFAULT_OPTIONS, () => {}).catch((e) => 'ERROR ' + e.message)
    out.pdf = await E.runExport({ kind: 'item', id: ${J(itemId)} }, 'pdf', E.DEFAULT_OPTIONS, () => {}).catch((e) => 'ERROR ' + e.message)
    return out
  })()`)
  for (const [format, file] of Object.entries(written)) {
    const ok = typeof file === 'string' && !file.startsWith('ERROR') && fs.existsSync(file) && fs.statSync(file).size > 500
    check(`export: ${format}`, ok, ok ? `${path.basename(file)}, ${fs.statSync(file).size} bytes` : file)
  }
  const docx = written.docx && fs.existsSync(written.docx) ? fs.readFileSync(written.docx) : Buffer.alloc(0)
  check('the Word file is a Word document', docx.subarray(0, 2).toString() === 'PK' && docx.includes(Buffer.from('word/document.xml')))
  const md = written.markdown && fs.existsSync(written.markdown) ? fs.readFileSync(written.markdown, 'utf8') : ''
  const pictures = path.join(exports, 'Sample Project - Research Notes_files', 'images')
  check('the Markdown has its pictures beside it', /Page 45 \(page 1 of the PDF\)/.test(md) && fs.existsSync(pictures) && fs.readdirSync(pictures).length >= 9)
  const bib = written.bibtex && fs.existsSync(written.bibtex) ? fs.readFileSync(written.bibtex, 'utf8') : ''
  check('the BibTeX has the notes in annote', /@article\{sample2025retrieval,/.test(bib) && /annote\s*=/.test(bib))

  // 8. A change made while the project file is being saved is kept, in the app and on disk.
  const kept = await c.evaluate(`(async () => {
    const S = ${F}.store
    const id = ${J(itemId)}
    S.editItem(id, (i) => ({ ...i, meta: { ...i.meta, citeKey: 'during' } }))
    const saving = S.saveTree()
    // Once the file is being written, change it again.
    for (let n = 0; n < 5000 && S.getProject().saveState !== 'saving'; n++) await new Promise((r) => setTimeout(r, 0))
    S.editItem(id, (i) => ({ ...i, meta: { ...i.meta, citeKey: 'after' } }))
    await saving
    await S.saveTree()
    return S.getProject().manifest.items.find((i) => i.id === id).meta.citeKey
  })()`)
  const savedManifest = JSON.parse(fs.readFileSync(projectFile, 'utf8'))
  const keptOnDisk = savedManifest.items.find((i) => i.id === itemId)?.meta?.citeKey
  check('a change made during a save is kept', kept === 'after' && keptOnDisk === 'after', { inApp: kept, onDisk: keptOnDisk })

  // 9. The About box.
  await c.evaluate(`${F}.runCommand('about')`)
  await sleep(700)
  const about = await c.evaluate(`document.querySelector('[role=dialog]')?.innerText ?? ''`)
  check(
    'About shows the version, developer, licence and copyright',
    /Version \d+\.\d+\.\d+/.test(about) && about.includes('Shahid Zafar, Multimedia University, Malaysia') && about.includes('PolyForm Strict License 1.0.0') && about.includes('Copyright © 2026 Shahid Zafar (freedomsoft.uk)'),
  )
  await shot('05-about')
  await c.evaluate(`${F}.ui.closeDialog()`)

  check('no page errors', c.errors.length === 0, c.errors)
} catch (err) {
  check('smoke test ran to the end', false, String(err?.message ?? err))
  await shot('99-failure').catch(() => {})
} finally {
  // Quit the way File > Exit does, so the close handshake is tested too.
  await c.evaluate(`${F}.runCommand('exit')`).catch(() => {})
  c.close()
  const exited = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 15000)
    app.once('exit', () => {
      clearTimeout(timer)
      resolve(true)
    })
  })
  check('the app quits cleanly', exited)
  if (!exited) app.kill()
  await sleep(1000)
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}

const failed = Object.entries(results).filter(([, r]) => !r.ok)
fs.writeFileSync(path.join(shots, 'results.json'), JSON.stringify(results, null, 2))
console.log(failed.length ? `\n${failed.length} check(s) failed` : '\nAll checks passed')
process.exit(failed.length ? 1 : 0)
