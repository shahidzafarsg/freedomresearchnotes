/**
 * The renderer's only door into the operating system.
 *
 * `call` reaches the handlers in main.cjs, project.cjs and capture.cjs, each of
 * which answers `{ ok, data }` or `{ ok: false, error }`; here that becomes a
 * resolved value or a thrown Error. Nothing general-purpose is exposed.
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron')

async function call(channel, ...args) {
  const r = await ipcRenderer.invoke(channel, ...args)
  if (!r || !r.ok) throw new Error((r && r.error) || `Request failed: ${channel}`)
  return r.data
}

/** Subscribes `fn` to `channel` and returns a function that unsubscribes. */
function on(channel, fn) {
  const handler = (_event, value) => fn(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('frn', {
  /** 'win32', 'darwin' or 'linux'. */
  platform: process.platform,
  call,
  on,
  /** The window title. */
  setTitle: (title) => ipcRenderer.send('window:setTitle', String(title)),
  /** Mirrors the interface's menus into the menu bar of a Mac. */
  setMenu: (menus) => ipcRenderer.send('menu:set', menus),
  /** The answer to a close request: true lets the window close. */
  answerClose: (proceed) => ipcRenderer.send('app:closeAnswer', !!proceed),
  /** Where a file dropped on the window lives on disk, or '' for anything else. */
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },
})
