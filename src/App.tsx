import { useEffect } from 'react'
import { call, isMac, on, pathForFile } from './lib/api'
import { debounce, errorMessage } from './lib/util'
import { handleShortcut } from './commands'
import { nativeMenus, runNativeCommand } from './menus'
import { closeProject, importPaths, loadSettings, openProject, rememberOpenItem, targetFolder, updateTitle } from './store/actions'
import { getProject, saveNow, useProject } from './store/project'
import { toast, ui, useUi } from './store/ui'
import TitleBar from './components/TitleBar'
import Ribbon from './components/Ribbon'
import Workspace from './components/Workspace'
import StartScreen from './components/StartScreen'
import StatusBar from './components/StatusBar'
import DialogHost from './components/dialogs/DialogHost'
import Toasts from './components/ui/Toasts'
import PopupMenu from './components/ui/PopupMenu'

const darkQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null

/** Light or dark, from the setting and, for "Same as the System", from the system. */
function applyTheme() {
  const theme = ui().settings?.theme ?? 'system'
  const dark = theme === 'dark' || (theme === 'system' && !!darkQuery?.matches)
  document.documentElement.classList.toggle('dark', dark)
  if (ui().dark !== dark) useUi.setState({ dark })
  call('window:setTheme', dark).catch(() => {})
}

/** Opens the project the app was started with, or the one open when it was last closed. */
async function openStartupProject() {
  let file: string | null = null
  try {
    file = await call<string | null>('app:startupProject')
  } catch {
    file = null
  }
  const s = ui().settings
  if (!file && s?.openLastProject && s.lastProject) file = s.lastProject
  if (file) await openProject(file)
}

let saveFailed = false

/** Saves notes a moment after each change, when AutoSave is on. */
const autoSave = debounce(() => {
  if (ui().settings?.autoSave === false || !getProject().manifest) return
  saveNow()
    .then(() => {
      saveFailed = false
    })
    .catch((err) => {
      // Said once; the status bar keeps showing it until a save works again.
      if (!saveFailed) toast(`Your notes could not be saved: ${errorMessage(err)}`, { tone: 'error' })
      saveFailed = true
    })
}, 1200)

/** Files and folders dropped anywhere on the window (the project panel handles its own). */
function wireDrop() {
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  const over = (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  }
  const drop = (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    const paths = Array.from(e.dataTransfer?.files ?? [])
      .map(pathForFile)
      .filter(Boolean)
    if (!paths.length) return
    const project = paths.find((p) => p.toLowerCase().endsWith('.frnotes'))
    if (project) {
      void openProject(project)
      return
    }
    if (!getProject().manifest) {
      toast('Create or open a project first, then drop your papers on it.')
      return
    }
    void importPaths(paths, targetFolder())
  }
  window.addEventListener('dragover', over)
  window.addEventListener('drop', drop)
  return () => {
    window.removeEventListener('dragover', over)
    window.removeEventListener('drop', drop)
  }
}

export default function App() {
  const hasProject = useProject((s) => !!s.manifest)
  const ribbon = useUi((s) => s.layout.ribbon)
  const contextMenu = useUi((s) => s.contextMenu)
  const ready = useUi((s) => !!s.settings)

  // Settings first, then the theme and the project to open.
  useEffect(() => {
    let live = true
    void loadSettings().then(() => {
      if (!live) return
      applyTheme()
      void openStartupProject()
    })
    const system = () => applyTheme()
    darkQuery?.addEventListener('change', system)
    const unTheme = useUi.subscribe((s, prev) => {
      if (s.settings?.theme !== prev.settings?.theme) applyTheme()
    })
    return () => {
      live = false
      darkQuery?.removeEventListener('change', system)
      unTheme()
    }
  }, [])

  // The main process: menu commands on a Mac, projects opened from outside, closing the window.
  useEffect(() => {
    const offs = [
      on<string>('menu:command', (id) => runNativeCommand(id)),
      on<string>('app:openProject', (file) => void openProject(file)),
      on<boolean>('window:fullscreen', (fullScreen) => useUi.setState({ fullScreen })),
      on('app:closeRequest', () => {
        autoSave.cancel()
        void closeProject()
          .catch(() => true)
          .then((ok) => window.frn?.answerClose(ok !== false))
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])

  // The keyboard. While a dialog is open, it has the keyboard to itself.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (ui().dialog || e.defaultPrevented) return
      handleShortcut(e)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])

  // Saving, the window title, and the source to reopen next time.
  useEffect(() => {
    const unProject = useProject.subscribe((s, prev) => {
      if (s.dirty !== prev.dirty && Object.keys(s.dirty).length) autoSave()
      if (s.manifest?.name !== prev.manifest?.name) updateTitle()
    })
    const unUi = useUi.subscribe((s, prev) => {
      if (s.openItemId !== prev.openItemId) rememberOpenItem(s.openItemId)
      // Turning AutoSave on saves what is waiting.
      if (s.settings?.autoSave && !prev.settings?.autoSave && Object.keys(getProject().dirty).length) autoSave()
    })
    // Leaving the window writes what is waiting at once.
    const blur = () => autoSave.flush()
    window.addEventListener('blur', blur)
    updateTitle()
    return () => {
      unProject()
      unUi()
      window.removeEventListener('blur', blur)
    }
  }, [])

  useEffect(() => wireDrop(), [])

  // A Mac's menu bar mirrors the menus, with what is checked and enabled now.
  useEffect(() => {
    if (!isMac) return
    const send = debounce(() => window.frn?.setMenu(nativeMenus()), 120)
    send()
    const unUi = useUi.subscribe((s, prev) => {
      if (
        s.settings !== prev.settings ||
        s.layout !== prev.layout ||
        s.tool !== prev.tool ||
        s.color !== prev.color ||
        s.viewer !== prev.viewer ||
        s.selection !== prev.selection ||
        s.openItemId !== prev.openItemId ||
        s.activeEntryId !== prev.activeEntryId ||
        s.fullScreen !== prev.fullScreen
      )
        send()
    })
    const unProject = useProject.subscribe((s, prev) => {
      if (s.manifest !== prev.manifest) send()
    })
    return () => {
      send.cancel()
      unUi()
      unProject()
    }
  }, [])

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      {ribbon && <Ribbon />}
      {ready && (hasProject ? <Workspace /> : <StartScreen />)}
      {!ready && <div className="flex-1 bg-bg" />}
      <StatusBar />
      <DialogHost />
      <Toasts />
      {contextMenu && <PopupMenu key={`${contextMenu.x},${contextMenu.y}`} items={contextMenu.items} x={contextMenu.x} y={contextMenu.y} onClose={() => useUi.setState({ contextMenu: null })} />}
    </div>
  )
}
