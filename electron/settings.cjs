/**
 * Application settings: one small JSON file in the user's application data
 * folder. Project data never lives here; a project keeps everything it needs
 * in its own folder, so it can be copied, synced or backed up as a whole.
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULTS = {
  /** 'light', 'dark' or 'system'. */
  theme: 'system',
  /** Notes are written to disk a moment after each change. */
  autoSave: true,
  /** Reopen the project that was open when the app was last closed. */
  openLastProject: true,
  lastProject: null,
  /** Newest first: [{ path, name, at }]. */
  recent: [],
  /** Window bounds and whether it was maximised. */
  window: null,
  /** Interface layout, owned by the renderer: panel widths, ribbon, and so on. */
  layout: null,
  highlightColor: 'yellow',
  /** Put the cursor in the comment when a passage is added to the notes. */
  focusCommentOnAdd: true,
  /** Join words split by a hyphen at a line end when text is taken from a PDF. */
  dehyphenate: true,
  /** Ask Crossref for a paper's details when its DOI is found. */
  doiLookup: true,
  /** Name imported papers "Author Year - Title" when their details are known for certain. */
  renameImports: true,
  /** Written into exported PDFs as the author of each highlight. */
  authorName: '',
  /** Draw PDF pages dark in the dark theme. */
  darkPages: false,
  citationStyle: 'apa',
}

let cache = null
let timer = null

const file = () => path.join(app.getPath('userData'), 'settings.json')

function load() {
  if (cache) return cache
  try {
    cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(), 'utf8')) }
  } catch {
    cache = { ...DEFAULTS }
  }
  return cache
}

function flush() {
  clearTimeout(timer)
  timer = null
  if (!cache) return
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    const tmp = `${file()}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2))
    fs.renameSync(tmp, file())
  } catch {
    /* settings are a convenience; failing to write them must never stop the app */
  }
}

function get() {
  return load()
}

function update(patch) {
  cache = { ...load(), ...patch }
  clearTimeout(timer)
  timer = setTimeout(flush, 200)
  return cache
}

/** Puts a project at the top of the recent list and remembers it as the last one open. */
function addRecent(projectPath, name) {
  const list = load().recent.filter((r) => r.path !== projectPath)
  list.unshift({ path: projectPath, name, at: Date.now() })
  return update({ recent: list.slice(0, 12), lastProject: projectPath })
}

function removeRecent(projectPath) {
  const s = load()
  return update({
    recent: s.recent.filter((r) => r.path !== projectPath),
    lastProject: s.lastProject === projectPath ? null : s.lastProject,
  })
}

module.exports = { get, update, flush, addRecent, removeRecent, DEFAULTS }
