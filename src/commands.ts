/**
 * Every command in the application, once: its name, its shortcut, whether it
 * can run now, and what it does. The menu bar, the Mac menu, the ribbon,
 * right-click menus and the keyboard all use these.
 */
import type { ColorName } from './types'
import { COLORS, COLOR_NAMES } from './lib/colors'
import { DOWNLOADS, ISSUES, WEBSITE, call, isMac, openLink } from './lib/api'
import { viewerBus } from './lib/viewerBus'
import { getProject, itemById } from './store/project'
import { type Tool, openDialog, setLayout, toast, ui, updateSettings, useUi } from './store/ui'
import {
  addOwnNote,
  closeProject,
  newFolder,
  newNotePage,
  openProject,
  openSampleProject,
  pickImport,
  saveProject,
  trashItems,
} from './store/actions'
import { goToNotesHere, goToPlaceOfActive } from './lib/sync'

export interface Command {
  label: string
  shortcut?: string
  run: () => void
  enabled?: () => boolean
  checked?: () => boolean
  /** Left to a text field when one has the focus (Ctrl+I is italic there). */
  notWhileTyping?: boolean
}

const hasProject = () => !!getProject().manifest
const openItem = () => itemById(ui().openItemId)
const hasSource = () => {
  const item = openItem()
  return !!item && item.type !== 'folder'
}
const viewerCan = (key: 'canAnnotate' | 'canZoom') => () => ui().viewer[key]
const setTool = (tool: Tool) => () => useUi.setState({ tool })

function applySelection(action: 'highlight' | 'highlightNote' | 'note') {
  const viewer = viewerBus.get()
  if (!viewer) {
    toast('Open a document, then select some text in it.')
    return
  }
  void viewer.applySelection(action).then((done) => {
    if (!done) toast('Select some text in the document first.')
  })
}

function editCommand(command: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll') {
  // The document's own editing commands, for whatever has the focus.
  document.execCommand(command)
}

function zoom(kind: 'in' | 'out' | 'page-width' | 'page-fit' | 'actual') {
  const v = viewerBus.get()
  if (!v) return
  if (kind === 'in') v.zoomIn?.()
  else if (kind === 'out') v.zoomOut?.()
  else v.setZoom?.(kind)
}

function togglePanel(key: 'treeOpen' | 'viewerOpen' | 'notesOpen') {
  setLayout({ [key]: !ui().layout[key] })
}

export const commands: Record<string, Command> = {
  // -- File
  newProject: { label: 'New Project…', shortcut: 'Ctrl+Shift+N', run: () => openDialog('newProject') },
  newFromZotero: { label: 'New Project from Zotero…', run: () => openDialog('zotero', { mode: 'new' }) },
  openProject: { label: 'Open Project…', shortcut: 'Ctrl+O', run: () => void openProject() },
  save: { label: 'Save', shortcut: 'Ctrl+S', run: () => void saveProject(), enabled: hasProject },
  saveAs: { label: 'Save Project As…', shortcut: 'Ctrl+Shift+S', run: () => openDialog('saveAs'), enabled: hasProject },
  autoSave: {
    label: 'Save Automatically',
    run: () => void updateSettings({ autoSave: !(ui().settings?.autoSave ?? true) }),
    checked: () => ui().settings?.autoSave !== false,
  },
  export: { label: 'Export…', shortcut: 'Ctrl+E', run: () => openDialog('export'), enabled: hasProject },
  exportDocx: { label: 'Word Document (.docx)…', run: () => openDialog('export', { format: 'docx' }), enabled: hasProject },
  exportHtml: { label: 'Web Page (.html and folder)…', run: () => openDialog('export', { format: 'html' }), enabled: hasProject },
  exportMarkdown: { label: 'Markdown (.md and folder)…', run: () => openDialog('export', { format: 'markdown' }), enabled: hasProject },
  exportBibtex: { label: 'BibTeX with Notes (.bib)…', run: () => openDialog('export', { format: 'bibtex' }), enabled: hasProject },
  exportPdf: {
    label: 'PDF with Highlights…',
    run: () => openDialog('export', { format: 'pdf' }),
    enabled: () => !!openItem()?.file?.toLowerCase().endsWith('.pdf'),
  },
  projectProps: { label: 'Project Properties…', run: () => openDialog('projectProps'), enabled: hasProject },
  revealProject: { label: isMac ? 'Show Project Folder in Finder' : 'Show Project Folder in Explorer', run: () => void call('project:reveal'), enabled: hasProject },
  closeProject: {
    label: 'Close Project',
    // Closed on purpose, it is not opened again when the app next starts.
    run: () =>
      void closeProject().then((closed) => {
        if (closed) void updateSettings({ lastProject: null })
      }),
    enabled: hasProject,
  },
  exit: { label: 'Exit', shortcut: 'Alt+F4', run: () => void call('app:quit') },

  // -- Edit
  undo: { label: 'Undo', shortcut: 'Ctrl+Z', run: () => editCommand('undo') },
  redo: { label: 'Redo', shortcut: isMac ? 'Ctrl+Shift+Z' : 'Ctrl+Y', run: () => editCommand('redo') },
  cut: { label: 'Cut', shortcut: 'Ctrl+X', run: () => editCommand('cut') },
  copy: { label: 'Copy', shortcut: 'Ctrl+C', run: () => editCommand('copy') },
  paste: { label: 'Paste', shortcut: 'Ctrl+V', run: () => editCommand('paste') },
  selectAll: { label: 'Select All', shortcut: 'Ctrl+A', run: () => editCommand('selectAll') },
  find: {
    label: 'Find in Document…',
    shortcut: 'Ctrl+F',
    run: () => useUi.setState({ findOpen: true }),
    enabled: () => ui().viewer.canZoom,
  },
  search: { label: 'Search Notes and Documents…', shortcut: 'Ctrl+Shift+F', run: () => useUi.setState({ searchOpen: true }), enabled: hasProject },
  rename: {
    label: 'Rename',
    shortcut: 'F2',
    notWhileTyping: true,
    run: () => {
      const id = ui().selection[ui().selection.length - 1] ?? ui().openItemId
      if (id) useUi.setState({ renaming: id })
    },
    enabled: () => hasProject() && (ui().selection.length > 0 || !!ui().openItemId),
  },
  delete: {
    label: 'Delete',
    shortcut: 'Del',
    notWhileTyping: true,
    run: () => trashItems(ui().selection),
    enabled: () => ui().selection.length > 0,
  },
  preferences: { label: isMac ? 'Settings…' : 'Preferences…', shortcut: 'Ctrl+,', run: () => openDialog('preferences') },

  // -- Insert
  importPdf: { label: 'PDF Documents…', shortcut: 'Ctrl+I', notWhileTyping: true, run: () => void pickImport('pdf'), enabled: hasProject },
  importHtml: { label: 'Web Pages (HTML)…', run: () => void pickImport('html'), enabled: hasProject },
  importImage: { label: 'Pictures…', run: () => void pickImport('image'), enabled: hasProject },
  importAny: { label: 'Files of Any Kind…', run: () => void pickImport('any'), enabled: hasProject },
  addWebsite: { label: 'Website…', shortcut: 'Ctrl+L', notWhileTyping: true, run: () => openDialog('website'), enabled: hasProject },
  importZotero: { label: 'From Zotero…', run: () => openDialog('zotero', { mode: 'into' }), enabled: hasProject },
  newFolder: { label: 'New Folder', shortcut: 'Ctrl+Shift+D', run: () => newFolder(), enabled: hasProject },
  newNotePage: { label: 'New Note Page', shortcut: 'Ctrl+Shift+P', run: () => void newNotePage(), enabled: hasProject },
  newNote: { label: 'New Note', shortcut: 'Ctrl+N', notWhileTyping: true, run: () => addOwnNote(), enabled: hasSource },

  // -- Annotate
  toolSelect: { label: 'Select Text', run: setTool('select'), checked: () => ui().tool === 'select', enabled: viewerCan('canAnnotate') },
  toolHighlight: { label: 'Highlight', run: setTool('highlight'), checked: () => ui().tool === 'highlight', enabled: viewerCan('canAnnotate') },
  toolHighlightNote: { label: 'Highlight and Add to Notes', run: setTool('highlightNote'), checked: () => ui().tool === 'highlightNote', enabled: viewerCan('canAnnotate') },
  toolNote: { label: 'Add to Notes', run: setTool('note'), checked: () => ui().tool === 'note', enabled: viewerCan('canAnnotate') },
  toolArea: { label: 'Snapshot of an Area', run: setTool('area'), checked: () => ui().tool === 'area', enabled: viewerCan('canAnnotate') },
  highlight: { label: 'Highlight Selection', shortcut: 'Ctrl+H', notWhileTyping: true, run: () => applySelection('highlight'), enabled: viewerCan('canAnnotate') },
  highlightNote: { label: 'Highlight and Add to Notes', shortcut: 'Ctrl+Shift+H', notWhileTyping: true, run: () => applySelection('highlightNote'), enabled: viewerCan('canAnnotate') },
  addToNotes: { label: 'Add Selection to Notes', shortcut: 'Ctrl+Shift+A', notWhileTyping: true, run: () => applySelection('note'), enabled: viewerCan('canAnnotate') },

  // -- View
  toggleTree: { label: 'Project Panel', shortcut: 'Ctrl+Shift+1', run: () => togglePanel('treeOpen'), checked: () => ui().layout.treeOpen },
  toggleViewer: { label: 'Document Panel', shortcut: 'Ctrl+Shift+2', run: () => togglePanel('viewerOpen'), checked: () => ui().layout.viewerOpen },
  toggleNotes: { label: 'Notes Panel', shortcut: 'Ctrl+Shift+3', run: () => togglePanel('notesOpen'), checked: () => ui().layout.notesOpen },
  toggleRibbon: { label: 'Ribbon', shortcut: 'Ctrl+F1', run: () => setLayout({ ribbon: !ui().layout.ribbon }), checked: () => ui().layout.ribbon },
  zoomIn: { label: 'Zoom In', shortcut: 'Ctrl+=', run: () => zoom('in'), enabled: viewerCan('canZoom') },
  zoomOut: { label: 'Zoom Out', shortcut: 'Ctrl+-', run: () => zoom('out'), enabled: viewerCan('canZoom') },
  fitPage: { label: 'Fit Page', shortcut: 'Ctrl+0', run: () => zoom('page-fit'), enabled: viewerCan('canZoom') },
  actualSize: { label: 'Actual Size', shortcut: 'Ctrl+1', run: () => zoom('actual'), enabled: viewerCan('canZoom') },
  fitWidth: { label: 'Fit Width', shortcut: 'Ctrl+2', run: () => zoom('page-width'), enabled: viewerCan('canZoom') },
  goToNotes: { label: 'Show Notes for This Place', shortcut: 'Alt+Right', notWhileTyping: true, run: () => goToNotesHere(), enabled: hasSource },
  goToPlace: { label: 'Show Place in Document', shortcut: 'Alt+Left', notWhileTyping: true, run: () => goToPlaceOfActive(), enabled: () => !!ui().activeEntryId },
  themeLight: { label: 'Light', run: () => void updateSettings({ theme: 'light' }), checked: () => ui().settings?.theme === 'light' },
  themeDark: { label: 'Dark', run: () => void updateSettings({ theme: 'dark' }), checked: () => ui().settings?.theme === 'dark' },
  themeSystem: { label: 'Same as the System', run: () => void updateSettings({ theme: 'system' }), checked: () => (ui().settings?.theme ?? 'system') === 'system' },
  darkPages: {
    label: 'Dark Pages in Dark Theme',
    run: () => void updateSettings({ darkPages: !ui().settings?.darkPages }),
    checked: () => !!ui().settings?.darkPages,
  },
  fullScreen: { label: 'Full Screen', shortcut: isMac ? 'Ctrl+Shift+F11' : 'F11', run: () => void call('window:toggleFullScreen'), checked: () => ui().fullScreen },

  // -- Help
  help: { label: 'Help', shortcut: 'F1', run: () => openDialog('help') },
  gettingStarted: { label: 'Getting Started', run: () => openDialog('help', { topic: 'start' }) },
  shortcuts: { label: 'Keyboard Shortcuts', run: () => openDialog('help', { topic: 'keys' }) },
  sample: { label: 'Open the Sample Project', run: () => void openSampleProject() },
  website: { label: 'FreedomSoft Website', run: () => openLink(WEBSITE) },
  downloads: { label: 'Downloads and Updates', run: () => openLink(DOWNLOADS) },
  reportProblem: { label: 'Report a Problem', run: () => openLink(ISSUES) },
  about: { label: 'About FreedomResearchNotes', run: () => openDialog('about') },
  devtools: { label: 'Developer Tools', shortcut: 'Ctrl+Shift+I', run: () => void call('window:toggleDevTools') },
}

/** The highlight colours as commands, for menus. */
export function colorCommands(): Record<string, Command> {
  const out: Record<string, Command> = {}
  for (const c of COLOR_NAMES) {
    out[`color-${c}`] = {
      label: COLORS[c].label,
      run: () => {
        useUi.setState({ color: c as ColorName })
        void updateSettings({ highlightColor: c as ColorName })
      },
      checked: () => ui().color === c,
    }
  }
  return out
}
Object.assign(commands, colorCommands())

export function runCommand(id: string) {
  const c = commands[id]
  if (!c) return
  if (c.enabled && !c.enabled()) return
  c.run()
}

// -- the keyboard ------------------------------------------------------------------------------

/** The shortcut a key press makes, in the form commands use: "Ctrl+Shift+H". */
export function shortcutOf(e: KeyboardEvent): string {
  const parts: string[] = []
  if (isMac ? e.metaKey : e.ctrlKey) parts.push('Ctrl')
  if (e.shiftKey) parts.push('Shift')
  if (e.altKey) parts.push('Alt')
  let key = e.key
  if (/^Digit\d$/.test(e.code)) key = e.code.slice(5)
  else if (e.code === 'Equal' || key === '+') key = '='
  else if (e.code === 'Minus') key = '-'
  else if (e.code === 'Comma') key = ','
  else if (key === 'Delete') key = 'Del'
  else if (key === 'ArrowLeft') key = 'Left'
  else if (key === 'ArrowRight') key = 'Right'
  else if (key.length === 1) key = key.toUpperCase()
  parts.push(key)
  return parts.join('+')
}

const byShortcut = new Map<string, string>()
for (const [id, c] of Object.entries(commands)) {
  if (c.shortcut && !['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'exit'].includes(id)) byShortcut.set(c.shortcut, id)
}
if (isMac) byShortcut.set('Backspace', 'delete')

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
}

/** Runs the command for a key press. Returns true when one ran. */
export function handleShortcut(e: KeyboardEvent): boolean {
  const combo = shortcutOf(e)
  const id = byShortcut.get(combo) ?? (combo === 'Del' || combo === 'Backspace' ? byShortcut.get(isMac ? 'Backspace' : 'Del') : undefined)
  if (!id) return false
  const c = commands[id]
  if (c.notWhileTyping && isTyping(e.target)) return false
  if (id === 'delete' && !document.activeElement?.closest('[data-tree]')) return false
  if (id === 'devtools' && !import.meta.env.DEV) return false
  if (c.enabled && !c.enabled()) return false
  e.preventDefault()
  e.stopPropagation()
  c.run()
  return true
}
