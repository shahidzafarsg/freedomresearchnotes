/**
 * FreedomResearchNotes: the Electron main process.
 *
 * It gives the interface a window and a proper origin, and it is the only part
 * of the application that touches the disk: the renderer asks, through the
 * preload bridge, for the few things it needs (open a project, read or write a
 * file inside it, show a dialog), and every path it names is checked here.
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell, nativeTheme, screen } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const { pathToFileURL } = require('node:url')
const settings = require('./settings.cjs')
const project = require('./project.cjs')
const { wireCapture } = require('./capture.cjs')
const { wireZotero } = require('./zotero.cjs')

const DEV = process.argv.includes('--dev')
const DEV_URL = 'http://localhost:5174'
const DIST = path.join(__dirname, '..', 'dist')
const IS_MAC = process.platform === 'darwin'
const APP_ID = 'uk.freedomsoft.freedomresearchnotes'

app.setAppUserModelId(APP_ID)
if (process.env.FRN_USER_DATA) app.setPath('userData', process.env.FRN_USER_DATA)

// -- a log, for problems on other people's computers -----------------------------

function log(...parts) {
  try {
    const dir = path.join(app.getPath('userData'), 'logs')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'main.log')
    if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.renameSync(file, `${file}.old`)
    const line = parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')
    fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`)
  } catch {
    /* logging must never stop the app */
  }
}
log('start', { version: app.getVersion(), electron: process.versions.electron, packaged: app.isPackaged, argv: process.argv.slice(1) })
process.on('uncaughtException', (err) => log('uncaughtException', String((err && err.stack) || err)))

// -- the project the app was launched on ------------------------------------------

/** A .frnotes file (or a project folder) on the command line: how a double-click arrives on Windows. */
function projectFromArgv(argv) {
  const args = argv.slice(app.isPackaged ? 1 : 2).filter((a) => a && !a.startsWith('-'))
  for (const a of args) {
    try {
      const abs = path.resolve(a)
      if (abs.toLowerCase().endsWith(project.EXT) && fs.existsSync(abs)) return abs
    } catch {
      /* not a path */
    }
  }
  return null
}

let startupProject = projectFromArgv(process.argv)
let mainWindow = null
let quitting = false

// macOS hands over a double-clicked project by open-file, before the window exists at launch.
app.on('open-file', (event, file) => {
  event.preventDefault()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:openProject', file)
    mainWindow.show()
    mainWindow.focus()
  } else {
    startupProject = file
    if (app.isReady()) createWindow()
  }
})

// -- protocols ------------------------------------------------------------------------

/**
 * `app://local/` serves the interface: a real, stable origin, which pdf.js
 * needs for its worker and which keeps the renderer's storage in one place.
 * `frnfile://project/<path>` serves the open project's files (pictures, web
 * pages and their styles) to the viewer, and nothing outside that folder.
 */
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  { scheme: 'frnfile', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
])

/** The types of the files a project holds: its pictures, and web pages with their styles and fonts. */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.xhtml': 'application/xhtml+xml',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
}

function serveProtocols() {
  if (!DEV) {
    protocol.handle('app', async (request) => {
      const { pathname } = new URL(request.url)
      const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname)
      const file = path.normalize(path.join(DIST, rel))
      if (file !== DIST && !file.startsWith(DIST + path.sep)) return new Response('Forbidden', { status: 403 })
      const res = await net.fetch(pathToFileURL(file).toString()).catch(() => null)
      if (res && res.ok) return res
      return net.fetch(pathToFileURL(path.join(DIST, 'index.html')).toString())
    })
  }

  protocol.handle('frnfile', async (request) => {
    const current = project.currentProject()
    if (!current) return new Response('No project', { status: 404 })
    const { pathname } = new URL(request.url)
    let abs
    try {
      abs = project.inside(decodeURIComponent(pathname).replace(/^\/+/, ''))
    } catch {
      return new Response('Forbidden', { status: 403 })
    }
    // Read with Node rather than fetched as a file: URL, since Chromium cannot
    // open a file whose path is longer than 260 characters on Windows.
    let data
    try {
      data = await fsp.readFile(abs)
    } catch {
      return new Response('Not found', { status: 404 })
    }
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache',
      },
    })
  })
}

// -- the window -------------------------------------------------------------------------

/** Title bar colours, matching the interface's own title bar in each theme. */
function titleBarColours(dark) {
  return dark ? { color: '#0c1a1c', symbolColor: '#dfe7e6' } : { color: '#115e59', symbolColor: '#ffffff' }
}

function isDarkTheme() {
  const theme = settings.get().theme
  return theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors)
}

function onScreen(bounds) {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea
    return bounds.x < a.x + a.width && bounds.x + bounds.width > a.x && bounds.y < a.y + a.height && bounds.y + bounds.height > a.y
  })
}

function createWindow() {
  const saved = settings.get().window
  const bounds = saved && saved.width && onScreen(saved) ? saved : { width: 1480, height: 920 }
  const dark = isDarkTheme()
  nativeTheme.themeSource = settings.get().theme || 'system'

  const win = new BrowserWindow({
    ...bounds,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'FreedomResearchNotes',
    backgroundColor: dark ? '#0f1316' : '#f4f6f7',
    titleBarStyle: 'hidden',
    ...(IS_MAC ? { trafficLightPosition: { x: 12, y: 11 } } : { titleBarOverlay: { ...titleBarColours(dark), height: 36 } }),
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  })
  mainWindow = win

  // Shown on its first paint, but never only then: on some PCs a hidden
  // window is never painted, and the app would run with no window at all.
  let shown = false
  const reveal = (why) => {
    if (shown || win.isDestroyed()) return
    shown = true
    log('showing window', why)
    if (saved && saved.maximized) win.maximize()
    win.show()
  }
  win.once('ready-to-show', () => reveal('ready-to-show'))
  win.webContents.once('did-finish-load', () => setTimeout(() => reveal('did-finish-load'), 200))
  setTimeout(() => reveal('timeout'), 3000)
  win.webContents.on('did-fail-load', (_e, code, desc, url) => log('did-fail-load', { code, desc, url }))
  win.webContents.on('render-process-gone', (_e, details) => log('render-process-gone', details))

  wireNavigation(win)
  wireContextMenu(win)
  wireClose(win)

  win.on('enter-full-screen', () => win.webContents.send('window:fullscreen', true))
  win.on('leave-full-screen', () => win.webContents.send('window:fullscreen', false))

  win.loadURL(DEV ? DEV_URL : 'app://local/index.html')
  return win
}

/** Links in notes or in a web page open in the user's browser, never in the app's window. */
function wireNavigation(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  const own = (url) => (DEV ? url.startsWith(DEV_URL) : url.startsWith('app://local/'))
  win.webContents.on('will-navigate', (event, url) => {
    if (own(url)) return
    event.preventDefault()
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)
  })
  // A link clicked inside an imported web page must not load the site into the viewer.
  win.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return
    const url = event.url
    if (url.startsWith('about:') || url.startsWith('frnfile:') || url.startsWith('data:') || own(url)) return
    event.preventDefault()
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)
  })
}

/** Spelling suggestions and the clipboard in text fields. Everything else has the app's own menus. */
function wireContextMenu(win) {
  win.webContents.on('context-menu', (_e, params) => {
    const items = []
    if (params.misspelledWord) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 6)) {
        items.push({ label: suggestion, click: () => win.webContents.replaceMisspelling(suggestion) })
      }
      if (!params.dictionarySuggestions.length) items.push({ label: 'No suggestions', enabled: false })
      items.push({
        label: 'Add to Dictionary',
        click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord),
      })
      items.push({ type: 'separator' })
    }
    if (params.isEditable) {
      items.push(
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { type: 'separator' },
        { role: 'selectAll' },
      )
    } else if (params.selectionText) {
      items.push({ role: 'copy' })
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
  })
}

/**
 * Closing asks the renderer first, so notes waiting to be saved are written,
 * and so unsaved work is never thrown away without asking.
 */
function wireClose(win) {
  let allowClose = false
  let gone = false
  let unresponsive = false
  win.webContents.on('render-process-gone', () => {
    gone = true
  })
  win.on('unresponsive', () => {
    unresponsive = true
  })
  win.on('responsive', () => {
    unresponsive = false
  })
  const saveBounds = () => {
    if (win.isDestroyed()) return
    const maximized = win.isMaximized()
    const state = { ...(settings.get().window || {}), maximized }
    if (!maximized && !win.isFullScreen() && !win.isMinimized()) Object.assign(state, win.getBounds())
    settings.update({ window: state })
  }
  win.on('close', (event) => {
    saveBounds()
    // With no page left to ask, there is nothing to wait for.
    if (allowClose || gone) return
    event.preventDefault()
    win.webContents.send('app:closeRequest')
    // A page that has stopped answering must not keep the window open forever.
    setTimeout(() => {
      if (!win.isDestroyed() && !allowClose && (gone || unresponsive)) {
        allowClose = true
        win.close()
      }
    }, 5000)
  })
  ipcMain.removeAllListeners('app:closeAnswer')
  ipcMain.on('app:closeAnswer', (event, proceed) => {
    if (event.sender !== win.webContents || !proceed) {
      quitting = false
      return
    }
    allowClose = true
    win.close()
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
}

// -- menus --------------------------------------------------------------------------------

/**
 * On Windows the interface draws its own menu bar. A Mac always has one at the
 * top of the screen: the renderer sends its menus here and they are mirrored
 * there, with the application menu a Mac user expects in front of them.
 */
const ROLE_FOR = { undo: 'undo', redo: 'redo', cut: 'cut', copy: 'copy', paste: 'paste', selectAll: 'selectAll' }

function macAccelerator(shortcut) {
  if (!shortcut || /\s/.test(shortcut)) return undefined
  return shortcut.replace(/Ctrl\+/g, 'CmdOrCtrl+').replace(/\bDel\b/, 'Backspace')
}

function buildNativeItems(items, send) {
  return items.map((it) => {
    if (it.separator) return { type: 'separator' }
    if (it.items) return { label: it.label, submenu: buildNativeItems(it.items, send) }
    if (ROLE_FOR[it.id]) return { role: ROLE_FOR[it.id] }
    return {
      label: it.label,
      accelerator: macAccelerator(it.shortcut),
      // Shortcuts are handled by the page; the menu only shows them.
      registerAccelerator: false,
      enabled: it.enabled !== false,
      type: it.checked === undefined ? 'normal' : 'checkbox',
      checked: !!it.checked,
      click: () => send(it.id),
    }
  })
}

function setMacMenu(menus) {
  const send = (id) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('menu:command', id)
  const template = [
    {
      label: 'FreedomResearchNotes',
      submenu: [
        { label: 'About FreedomResearchNotes', click: () => send('about') },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Cmd+,', click: () => send('preferences') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    ...menus.map((m) => ({
      label: m.label,
      role: m.id === 'help' ? 'help' : undefined,
      submenu: buildNativeItems(m.items, send),
    })),
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] },
  ]
  if (DEV) template.push({ label: 'Developer', submenu: [{ role: 'toggleDevTools' }, { role: 'forceReload' }] })
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function buildInitialMenu() {
  if (IS_MAC) {
    setMacMenu([])
    return
  }
  Menu.setApplicationMenu(
    DEV ? Menu.buildFromTemplate([{ label: 'Developer', submenu: [{ role: 'toggleDevTools' }, { role: 'forceReload' }] }]) : null,
  )
}

// -- the rest of the IPC surface ----------------------------------------------------------

/** Paths the user chose in a Save dialog this session: the only places outside a project the app writes. */
const allowedWrites = new Set()

/**
 * For the smoke test only: a folder that stands in for the Save dialog, so an
 * export can be checked without anyone at the keyboard. Set by whoever starts
 * the app, never by the page.
 */
const TEST_EXPORTS = process.env.FRN_TEST_EXPORTS ? path.resolve(process.env.FRN_TEST_EXPORTS) : null

function resourcesDir() {
  return app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'resources')
}

function textCacheFile(key) {
  if (!/^[a-f0-9]{16,64}$/.test(String(key))) throw new Error('Bad cache key.')
  return path.join(app.getPath('userData'), 'text-cache', `${key}.json`)
}

function crossrefType(type) {
  return (
    {
      'journal-article': 'article',
      book: 'book',
      monograph: 'book',
      'edited-book': 'book',
      'book-chapter': 'chapter',
      'book-section': 'chapter',
      'proceedings-article': 'conference',
      report: 'report',
      dissertation: 'thesis',
      'posted-content': 'preprint',
      dataset: 'dataset',
    }[type] || 'other'
  )
}

async function lookupDoi(doi) {
  const clean = String(doi || '')
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
  if (!/^10\.\d{4,9}\/\S+$/.test(clean)) throw new Error('That is not a DOI. A DOI starts with 10. followed by a slash.')
  const res = await net.fetch(`https://api.crossref.org/works/${encodeURIComponent(clean)}`, {
    headers: { 'User-Agent': `FreedomResearchNotes/${app.getVersion()} (https://freedomsoft.uk)` },
  })
  if (res.status === 404) throw new Error('No publication with that DOI was found at Crossref.')
  if (!res.ok) throw new Error(`Crossref did not answer (${res.status}).`)
  const m = (await res.json()).message || {}
  const date = (m.issued || m['published-print'] || m['published-online'] || m.created || {})['date-parts']
  const strip = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return {
    kind: crossrefType(m.type),
    title: strip((m.title || [])[0]),
    authors: (m.author || []).map((a) => ({ family: a.family || a.name || '', given: a.given || '' })),
    year: date && date[0] && date[0][0] ? String(date[0][0]) : '',
    publication: strip((m['container-title'] || [])[0]),
    volume: m.volume || '',
    issue: m.issue || '',
    pages: m.page || '',
    publisher: m.publisher || '',
    doi: m.DOI || clean,
    url: m.URL || `https://doi.org/${clean}`,
    abstract: strip(m.abstract),
  }
}

/** Copies the sample project into Documents and returns its project file. */
async function openSampleProject() {
  const source = path.join(resourcesDir(), 'sample')
  const inner = fs.existsSync(source) ? fs.readdirSync(source).find((f) => fs.statSync(path.join(source, f)).isDirectory()) : null
  if (!inner) throw new Error('The sample project is not included in this copy of the app.')
  const base = path.join(app.getPath('documents'), 'FreedomResearchNotes')
  await fsp.mkdir(base, { recursive: true })
  const dest = project.uniquePath(base, inner)
  await fsp.cp(path.join(source, inner), dest, { recursive: true })
  const manifest = fs.readdirSync(dest).find((f) => f.endsWith(project.EXT))
  return path.join(dest, manifest)
}

function wireApp() {
  const h = (channel, fn) => project.handle(ipcMain, channel, fn)
  const winOf = (event) => BrowserWindow.fromWebContents(event.sender)

  h('app:info', async () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    documents: app.getPath('documents'),
    dev: DEV,
  }))
  h('app:startupProject', async () => {
    const file = startupProject
    startupProject = null
    return file
  })
  h('app:readResource', async (_e, name) => {
    const file = { license: 'LICENSE', notices: 'THIRD_PARTY_NOTICES.md' }[name]
    if (!file) throw new Error('Unknown document.')
    const where = app.isPackaged ? path.join(process.resourcesPath, file) : path.join(__dirname, '..', file)
    return fsp.readFile(where, 'utf8')
  })
  h('app:sampleProject', async () => openSampleProject())
  h('app:quit', async () => {
    quitting = true
    mainWindow?.close()
    return true
  })

  h('settings:get', async () => settings.get())
  h('settings:update', async (_e, patch) => {
    const next = settings.update(patch || {})
    if (patch && 'theme' in patch) nativeTheme.themeSource = next.theme
    return next
  })
  h('recent:remove', async (_e, file) => settings.removeRecent(file))
  h('recent:clear', async () => settings.update({ recent: [] }))

  h('dialog:pickFolder', async (event, { title, defaultPath } = {}) => {
    const picked = await dialog.showOpenDialog(winOf(event), {
      title: title || 'Choose a folder',
      defaultPath: defaultPath || app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory'],
    })
    return picked.canceled ? null : picked.filePaths[0] || null
  })
  h('dialog:pickSave', async (event, { title, defaultPath, filters } = {}) => {
    if (TEST_EXPORTS) {
      const file = path.join(TEST_EXPORTS, path.basename(String(defaultPath || 'export')))
      allowedWrites.add(file)
      return file
    }
    const picked = await dialog.showSaveDialog(winOf(event), { title, defaultPath, filters })
    if (picked.canceled || !picked.filePath) return null
    allowedWrites.add(path.resolve(picked.filePath))
    return picked.filePath
  })
  h('dialog:message', async (event, options) => {
    const r = await dialog.showMessageBox(winOf(event), {
      type: options.type || 'none',
      title: options.title || 'FreedomResearchNotes',
      message: String(options.message || ''),
      detail: options.detail ? String(options.detail) : undefined,
      buttons: Array.isArray(options.buttons) ? options.buttons.map(String) : ['OK'],
      defaultId: options.defaultId ?? 0,
      cancelId: options.cancelId ?? 0,
      noLink: true,
    })
    return r.response
  })

  /**
   * Writes an export: the file the user chose, and beside it any extra files
   * (pictures for a Markdown export), each given as data or as a file of the
   * open project to copy. Extras never land outside the chosen file's folder.
   */
  h('export:write', async (_e, { file, data, extras }) => {
    const target = path.resolve(String(file))
    if (!allowedWrites.has(target)) throw new Error('Choose where to save the export first.')
    await project.writeAtomic(target, Buffer.from(data))
    const dir = path.dirname(target)
    for (const extra of Array.isArray(extras) ? extras : []) {
      const dest = path.resolve(dir, String(extra.rel))
      if (!dest.startsWith(dir + path.sep)) continue
      await fsp.mkdir(path.dirname(dest), { recursive: true })
      if (extra.fromProject) {
        const from = project.inside(extra.fromProject)
        // A web page's folder is copied whole, with its pictures and styles.
        if ((await fsp.stat(from)).isDirectory()) await fsp.cp(from, dest, { recursive: true, force: true })
        else await fsp.copyFile(from, dest)
      } else if (extra.data) {
        await fsp.writeFile(dest, Buffer.from(extra.data))
      }
    }
    return target
  })
  h('export:open', async (_e, file) => {
    const target = path.resolve(String(file))
    if (!allowedWrites.has(target)) throw new Error('Unknown file.')
    const problem = await shell.openPath(target)
    if (problem) throw new Error(problem)
    return true
  })
  h('export:reveal', async (_e, file) => {
    const target = path.resolve(String(file))
    if (!allowedWrites.has(target)) throw new Error('Unknown file.')
    shell.showItemInFolder(target)
    return true
  })

  h('shell:openExternal', async (_e, url) => {
    if (!/^(https?|mailto):/i.test(String(url))) throw new Error('Only web and e-mail links can be opened.')
    await shell.openExternal(String(url))
    return true
  })

  h('cache:get', async (_e, key) => {
    try {
      return JSON.parse(await fsp.readFile(textCacheFile(key), 'utf8'))
    } catch {
      return null
    }
  })
  h('cache:set', async (_e, key, value) => {
    await project.writeAtomic(textCacheFile(key), JSON.stringify(value))
    return true
  })

  h('meta:lookupDoi', async (_e, doi) => lookupDoi(doi))

  h('window:setTheme', async (event, dark) => {
    const win = winOf(event)
    if (!win || win.isDestroyed()) return false
    win.setBackgroundColor(dark ? '#0f1316' : '#f4f6f7')
    if (!IS_MAC) win.setTitleBarOverlay({ ...titleBarColours(!!dark), height: 36 })
    return true
  })
  h('window:capture', async (event, rect) => {
    const win = winOf(event)
    const r = {
      x: Math.max(0, Math.round(rect.x)),
      y: Math.max(0, Math.round(rect.y)),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height)),
    }
    const image = await win.webContents.capturePage(r)
    return image.toPNG()
  })
  h('window:toggleFullScreen', async (event) => {
    const win = winOf(event)
    win.setFullScreen(!win.isFullScreen())
    return win.isFullScreen()
  })
  h('window:toggleDevTools', async (event) => {
    winOf(event).webContents.toggleDevTools()
    return true
  })

  ipcMain.on('window:setTitle', (event, title) => {
    const win = winOf(event)
    if (win && !win.isDestroyed()) win.setTitle(String(title))
  })
  ipcMain.on('menu:set', (_event, menus) => {
    if (IS_MAC && Array.isArray(menus)) setMacMenu(menus)
  })
}

// -- start ----------------------------------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
    if (!win) return
    if (!win.isVisible()) win.show()
    if (win.isMinimized()) win.restore()
    if (!onScreen(win.getBounds())) win.center()
    win.focus()
    const file = projectFromArgv(argv)
    if (file) win.webContents.send('app:openProject', file)
  })

  app.whenReady().then(() => {
    serveProtocols()
    wireApp()
    project.wireProject(ipcMain, (opened) => {
      settings.addRecent(opened.manifestPath, opened.manifest.name)
      if (IS_MAC) app.addRecentDocument(opened.manifestPath)
    })
    wireCapture(ipcMain)
    wireZotero(ipcMain)
    buildInitialMenu()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('before-quit', () => {
    quitting = true
  })
  app.on('window-all-closed', () => {
    if (!IS_MAC || quitting) app.quit()
  })
  app.on('will-quit', () => settings.flush())
}
