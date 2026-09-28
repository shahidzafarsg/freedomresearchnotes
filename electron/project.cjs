/**
 * A research project on disk, and everything the renderer may do to it.
 *
 *   <Project>/
 *     <Project>.frnotes   the project file: its folders, sources and their details
 *     pdfs/               imported papers
 *     web/                web pages, each in a folder of its own, and website snapshots
 *     images/             imported pictures
 *     notes/              the notes of each source, one JSON file per source
 *     screenshots/        a picture of the place each passage was taken from
 *     exports/            Word, Markdown and BibTeX exports
 *
 * Paths inside a project are stored relative to its folder with forward
 * slashes, so a project can be moved, copied, zipped or synced and still open.
 * The renderer names files only by those relative paths, and every one of
 * them is checked here to lie inside the open project.
 */
const { dialog, shell, BrowserWindow } = require('electron')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const FORMAT = 'FreedomResearchNotes'
const EXT = '.frnotes'
const SUBFOLDERS = ['pdfs', 'web', 'images', 'notes', 'screenshots', 'exports']

const KIND_BY_EXT = {
  '.pdf': 'pdf',
  '.html': 'html',
  '.htm': 'html',
  '.xhtml': 'html',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.gif': 'image',
  '.webp': 'image',
  '.bmp': 'image',
  '.svg': 'image',
  '.avif': 'image',
}
const FOLDER_BY_KIND = { pdf: 'pdfs', html: 'web', image: 'images' }

/** The open project: `{ root, manifestPath }`, or null. */
let current = null

function currentProject() {
  return current
}

// -- names and paths -----------------------------------------------------------

/** A name that is safe as a file or folder name on Windows and macOS alike. */
function safeName(name, fallback = 'Untitled') {
  let n = String(name ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(n)) n = `${n}_`
  if (!n) n = fallback
  return n.slice(0, 120).trim()
}

/** `dir/base.ext`, or `dir/base (2).ext` and so on if that is taken. */
function uniquePath(dir, base, ext = '') {
  let candidate = path.join(dir, base + ext)
  for (let i = 2; fs.existsSync(candidate); i++) candidate = path.join(dir, `${base} (${i})${ext}`)
  return candidate
}

function requireProject() {
  if (!current) throw new Error('No project is open.')
  return current
}

/** The absolute path of a project-relative path, refusing anything outside the project. */
function inside(rel) {
  const { root } = requireProject()
  const abs = path.resolve(root, String(rel ?? ''))
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('That path is outside the project.')
  return abs
}

function toRel(abs) {
  return path.relative(requireProject().root, abs).split(path.sep).join('/')
}

async function writeAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await fsp.writeFile(tmp, data)
  try {
    await fsp.rename(tmp, file)
  } catch (err) {
    // A virus scanner or sync client can hold the old file for a moment.
    await new Promise((r) => setTimeout(r, 150))
    try {
      await fsp.rename(tmp, file)
    } catch {
      await fsp.writeFile(file, data)
      await fsp.rm(tmp, { force: true })
      if (err && err.code !== 'EPERM' && err.code !== 'EBUSY' && err.code !== 'EACCES') throw err
    }
  }
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1')
    fs.createReadStream(file)
      .on('data', (d) => hash.update(d))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

function newId() {
  return crypto.randomBytes(8).toString('hex')
}

// -- creating, opening and saving ------------------------------------------------

function emptyManifest(name) {
  const now = new Date().toISOString()
  return {
    format: FORMAT,
    version: 1,
    id: newId(),
    name,
    description: '',
    created: now,
    modified: now,
    colorLabels: {},
    items: [],
  }
}

async function ensureFolders(root) {
  for (const sub of SUBFOLDERS) await fsp.mkdir(path.join(root, sub), { recursive: true })
}

/** Makes `<parent>/<name>/` with its subfolders and project file, and opens it. */
async function create(parent, rawName) {
  const name = safeName(rawName, 'Research Project')
  if (!parent || !fs.existsSync(parent)) throw new Error('The folder chosen for the project does not exist.')
  const root = path.join(parent, name)
  if (fs.existsSync(root)) {
    const entries = await fsp.readdir(root)
    if (entries.length) throw new Error(`A folder named "${name}" already exists there. Choose another name or location.`)
  }
  await fsp.mkdir(root, { recursive: true })
  await ensureFolders(root)
  const manifest = emptyManifest(name)
  const manifestPath = path.join(root, name + EXT)
  await writeAtomic(manifestPath, JSON.stringify(manifest, null, 2))
  return open(manifestPath)
}

/** Reads a project file and every notes file it names. */
async function open(manifestPath) {
  let file = path.resolve(String(manifestPath))
  // A folder that holds a project may be given instead of the file itself.
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    const inner = (await fsp.readdir(file)).find((f) => f.toLowerCase().endsWith(EXT))
    if (!inner) throw new Error('That folder does not contain a FreedomResearchNotes project.')
    file = path.join(file, inner)
  }
  let manifest
  try {
    manifest = JSON.parse(await fsp.readFile(file, 'utf8'))
  } catch (err) {
    if (err && err.code === 'ENOENT') throw new Error('The project file could not be found. It may have been moved or deleted.')
    throw new Error('The project file could not be read. It may be damaged.')
  }
  if (!manifest || manifest.format !== FORMAT || !Array.isArray(manifest.items)) {
    throw new Error('That file is not a FreedomResearchNotes project.')
  }
  const root = path.dirname(file)
  current = { root, manifestPath: file }
  await ensureFolders(root).catch(() => {})

  const notes = {}
  for (const item of manifest.items) {
    if (!item || typeof item.notesFile !== 'string') continue
    try {
      notes[item.notesFile] = JSON.parse(await fsp.readFile(inside(item.notesFile), 'utf8'))
    } catch {
      notes[item.notesFile] = null
    }
  }
  return { root, manifestPath: file, manifest, notes }
}

function close() {
  current = null
}

async function saveManifest(manifest) {
  const { manifestPath } = requireProject()
  if (!manifest || manifest.format !== FORMAT) throw new Error('Not a project.')
  await writeAtomic(manifestPath, JSON.stringify(manifest, null, 2))
  return true
}

/**
 * Copies the whole project folder to `<parent>/<name>/` and names its project
 * file after the new name. The copy is then opened by the renderer.
 */
async function saveAs(parent, rawName) {
  const { root, manifestPath } = requireProject()
  const name = safeName(rawName, 'Research Project')
  const dest = path.join(parent, name)
  if (dest === root || dest.startsWith(root + path.sep)) throw new Error('A project cannot be copied into itself.')
  if (fs.existsSync(dest) && (await fsp.readdir(dest)).length) {
    throw new Error(`A folder named "${name}" already exists there. Choose another name or location.`)
  }
  await fsp.cp(root, dest, { recursive: true, errorOnExist: false, force: true })
  const copied = path.join(dest, path.basename(manifestPath))
  const target = path.join(dest, name + EXT)
  const manifest = JSON.parse(await fsp.readFile(copied, 'utf8'))
  manifest.name = name
  manifest.id = newId()
  manifest.modified = new Date().toISOString()
  await writeAtomic(target, JSON.stringify(manifest, null, 2))
  if (copied.toLowerCase() !== target.toLowerCase()) await fsp.rm(copied, { force: true })
  return target
}

// -- files inside the project ------------------------------------------------------

async function readFile(rel) {
  return fsp.readFile(inside(rel))
}

async function writeFile(rel, data) {
  const abs = inside(rel)
  if (abs === requireProject().manifestPath) throw new Error('The project file is written by Save.')
  await writeAtomic(abs, Buffer.from(data))
  return true
}

async function exists(rel) {
  try {
    await fsp.access(inside(rel))
    return true
  } catch {
    return false
  }
}

/** A path under `dir` for a new file, unique: `{ rel }`. */
function reservePath(dir, name, ext) {
  const folder = inside(dir)
  fs.mkdirSync(folder, { recursive: true })
  return toRel(uniquePath(folder, safeName(name), ext))
}

/** Renames a file or folder in place, keeping its extension. Returns the new relative path. */
async function renamePath(rel, name) {
  const abs = inside(rel)
  if (!fs.existsSync(abs)) return rel
  const isDir = (await fsp.stat(abs)).isDirectory()
  const ext = isDir ? '' : path.extname(abs)
  const base = safeName(name)
  const dir = path.dirname(abs)
  const wanted = path.join(dir, base + ext)
  if (wanted === abs) return rel
  // Only the letter case changes: rename directly, since the "existing" file is this one.
  const target = wanted.toLowerCase() === abs.toLowerCase() ? wanted : uniquePath(dir, base, ext)
  await fsp.rename(abs, target)
  return toRel(target)
}

/**
 * Removes files for good when the project's Trash is emptied. They go to the
 * computer's own Recycle Bin (or Bin on a Mac) where it can take them, so even
 * this can be undone from outside the app.
 */
async function removePaths(rels) {
  const removed = []
  for (const rel of rels) {
    let abs
    try {
      abs = inside(rel)
    } catch {
      continue
    }
    if (abs === requireProject().root || !fs.existsSync(abs)) continue
    try {
      await shell.trashItem(abs)
    } catch {
      await fsp.rm(abs, { recursive: true, force: true }).catch(() => {})
    }
    removed.push(rel)
  }
  return removed
}

/** Every file in the folders a source can live in, for finding files added outside the app. */
async function listSourceFiles() {
  const { root } = requireProject()
  const out = []
  const walk = async (dir, depth) => {
    let entries = []
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const abs = path.join(dir, e.name)
      if (e.isDirectory()) {
        // A web page's own folder, but never the pictures folder the page came with.
        if (depth < 1 && !/_files$/i.test(e.name)) await walk(abs, depth + 1)
      } else if (KIND_BY_EXT[path.extname(e.name).toLowerCase()]) {
        out.push(toRel(abs))
      }
    }
  }
  for (const sub of ['pdfs', 'web', 'images']) await walk(path.join(root, sub), 0)
  return out
}

// -- importing ---------------------------------------------------------------------------

/**
 * Folders a saved web page refers to by a relative path, such as the
 * `Page_files` folder a browser writes beside a page saved complete. Found by
 * reading the page, so it works whatever language the browser named it in.
 */
function companionFolders(htmlFile) {
  const dir = path.dirname(htmlFile)
  let text = ''
  try {
    text = fs.readFileSync(htmlFile, 'latin1')
  } catch {
    return []
  }
  const found = new Set()
  const re = /(?:src|href)\s*=\s*["']([^"'#?]+?)\//gi
  let m
  while ((m = re.exec(text))) {
    const first = m[1].trim()
    if (!first || /^[a-z][a-z0-9+.-]*:/i.test(first) || first.startsWith('/') || first.startsWith('.')) continue
    let seg = first.split('/')[0]
    try {
      seg = decodeURIComponent(seg)
    } catch {
      /* keep it as written */
    }
    const abs = path.join(dir, seg)
    if (!found.has(abs) && fs.existsSync(abs) && fs.statSync(abs).isDirectory()) found.add(abs)
  }
  return [...found]
}

async function importFile(src) {
  const ext = path.extname(src).toLowerCase()
  const kind = KIND_BY_EXT[ext]
  const label = path.basename(src)
  if (!kind) return { error: `"${label}" is not a PDF, a web page or a picture.`, source: src }
  const stat = await fsp.stat(src)
  const base = safeName(path.basename(src, path.extname(src)))
  const { root } = requireProject()
  let dest
  if (kind === 'html') {
    // Each page gets a folder of its own, so the file keeps its name and the
    // relative links to its pictures and styles keep working.
    const folder = uniquePath(path.join(root, 'web'), base)
    await fsp.mkdir(folder, { recursive: true })
    dest = path.join(folder, path.basename(src))
    await fsp.copyFile(src, dest)
    for (const extra of companionFolders(src)) {
      await fsp.cp(extra, path.join(folder, path.basename(extra)), { recursive: true }).catch(() => {})
    }
  } else {
    dest = uniquePath(path.join(root, FOLDER_BY_KIND[kind]), base, ext)
    await fsp.copyFile(src, dest)
  }
  return { kind, file: toRel(dest), name: base, size: stat.size, sha1: await hashFile(dest), source: src }
}

/**
 * Copies files into the project. A folder is imported with its contents, and
 * comes back as `{ kind: 'folder', name, children }` so the same folders can be
 * made in the project.
 */
async function importPaths(paths, budget = { files: 2000 }) {
  const results = []
  for (const p of paths) {
    let stat
    try {
      stat = await fsp.stat(p)
    } catch {
      results.push({ error: `"${path.basename(p)}" could not be found.`, source: p })
      continue
    }
    if (stat.isDirectory()) {
      const entries = (await fsp.readdir(p, { withFileTypes: true }))
        .filter((e) => e.isDirectory() ? !/_files$/i.test(e.name) : KIND_BY_EXT[path.extname(e.name).toLowerCase()])
        .map((e) => path.join(p, e.name))
      const children = await importPaths(entries, budget)
      if (children.some((c) => !c.error)) results.push({ kind: 'folder', name: safeName(path.basename(p), 'Folder'), children })
      continue
    }
    if (budget.files-- <= 0) break
    try {
      results.push(await importFile(p))
    } catch (err) {
      results.push({ error: `"${path.basename(p)}" could not be imported: ${err.message}`, source: p })
    }
  }
  return results
}

const IMPORT_FILTERS = {
  pdf: [{ name: 'PDF documents', extensions: ['pdf'] }],
  html: [{ name: 'Web pages', extensions: ['html', 'htm', 'xhtml'] }],
  image: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'] }],
  any: [
    { name: 'PDFs, web pages and pictures', extensions: ['pdf', 'html', 'htm', 'xhtml', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'] },
    { name: 'All files', extensions: ['*'] },
  ],
}
const IMPORT_TITLES = {
  pdf: 'Import PDF documents',
  html: 'Import web pages',
  image: 'Import pictures',
  any: 'Import files',
}

async function pickAndImport(win, kind) {
  const picked = await dialog.showOpenDialog(win, {
    title: IMPORT_TITLES[kind] ?? IMPORT_TITLES.any,
    filters: IMPORT_FILTERS[kind] ?? IMPORT_FILTERS.any,
    properties: ['openFile', 'multiSelections'],
  })
  if (picked.canceled || !picked.filePaths.length) return null
  return importPaths(picked.filePaths)
}

// -- the IPC surface ------------------------------------------------------------------------

/** Wraps a handler so the renderer always gets `{ ok, data }` or `{ ok: false, error }`. */
function handle(ipcMain, channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return { ok: true, data: await fn(event, ...args) }
    } catch (err) {
      return { ok: false, error: (err && err.message) || String(err) }
    }
  })
}

function wireProject(ipcMain, onOpened) {
  const winOf = (event) => BrowserWindow.fromWebContents(event.sender)

  handle(ipcMain, 'project:create', async (_e, { parent, name }) => {
    const result = await create(parent, name)
    onOpened(result)
    return result
  })
  handle(ipcMain, 'project:open', async (_e, file) => {
    const result = await open(file)
    onOpened(result)
    return result
  })
  // Only asks: the renderer saves and closes the project that is open before opening this one.
  handle(ipcMain, 'project:pickOpen', async (event) => {
    const picked = await dialog.showOpenDialog(winOf(event), {
      title: 'Open a research project',
      filters: [{ name: 'FreedomResearchNotes projects', extensions: ['frnotes'] }],
      properties: ['openFile'],
    })
    return picked.canceled ? null : picked.filePaths[0] || null
  })
  handle(ipcMain, 'project:close', async () => close())
  handle(ipcMain, 'project:saveManifest', async (_e, manifest) => saveManifest(manifest))
  handle(ipcMain, 'project:saveAs', async (_e, { parent, name }) => saveAs(parent, name))
  handle(ipcMain, 'project:readFile', async (_e, rel) => readFile(rel))
  handle(ipcMain, 'project:readText', async (_e, rel) => (await readFile(rel)).toString('utf8'))
  handle(ipcMain, 'project:writeFile', async (_e, rel, data) => writeFile(rel, data))
  handle(ipcMain, 'project:writeText', async (_e, rel, text) => writeFile(rel, Buffer.from(String(text), 'utf8')))
  handle(ipcMain, 'project:exists', async (_e, rel) => exists(rel))
  handle(ipcMain, 'project:reservePath', async (_e, { dir, name, ext }) => reservePath(dir, name, ext))
  handle(ipcMain, 'project:renamePath', async (_e, { rel, name }) => renamePath(rel, name))
  handle(ipcMain, 'project:removePaths', async (_e, rels) => removePaths(Array.isArray(rels) ? rels : []))
  handle(ipcMain, 'project:listSourceFiles', async () => listSourceFiles())
  // A file just copied in that turned out to be in the project already. It is
  // the app's own copy, so it is removed for good; the original is untouched.
  handle(ipcMain, 'project:discard', async (_e, rel) => {
    const parts = String(rel).split('/')
    if (!['pdfs', 'web', 'images'].includes(parts[0])) throw new Error('Only imported files can be discarded.')
    const abs = inside(rel)
    // An imported web page has a folder of its own.
    const target = parts[0] === 'web' && parts.length > 2 ? path.dirname(abs) : abs
    await fsp.rm(target, { recursive: true, force: true })
    return true
  })
  handle(ipcMain, 'project:import', async (_e, paths) => importPaths(Array.isArray(paths) ? paths.map(String) : []))
  handle(ipcMain, 'project:pickImport', async (event, kind) => pickAndImport(winOf(event), kind))
  handle(ipcMain, 'project:hash', async (_e, rel) => hashFile(inside(rel)))
  handle(ipcMain, 'project:stat', async (_e, rel) => {
    const s = await fsp.stat(inside(rel))
    return { size: s.size, modified: s.mtimeMs }
  })
  handle(ipcMain, 'project:reveal', async (_e, rel) => {
    const abs = rel ? inside(rel) : requireProject().manifestPath
    shell.showItemInFolder(abs)
    return true
  })
  handle(ipcMain, 'project:openExternally', async (_e, rel) => {
    const problem = await shell.openPath(inside(rel))
    if (problem) throw new Error(problem)
    return true
  })
}

module.exports = {
  wireProject,
  currentProject,
  inside,
  toRel,
  safeName,
  uniquePath,
  writeAtomic,
  hashFile,
  handle,
  EXT,
  KIND_BY_EXT,
}
