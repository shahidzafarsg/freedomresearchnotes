/**
 * The menus: File, Edit, Insert, Annotate, View and Help. Drawn in the title
 * bar on Windows and mirrored into the menu bar on a Mac.
 */
import { createElement } from 'react'
import { FileText } from 'lucide-react'
import { commands, runCommand } from './commands'
import { COLOR_NAMES } from './lib/colors'
import { isMac } from './lib/api'
import { ui, type MenuItem } from './store/ui'
import { openProject } from './store/actions'

type Entry = string | '-' | { label: string; items: Entry[] } | { dynamic: 'recent'; label: string }

export interface MenuDef {
  id: string
  label: string
  items: Entry[]
}

export const MENUS: MenuDef[] = [
  {
    id: 'file',
    label: 'File',
    items: [
      'newProject',
      'newFromZotero',
      'openProject',
      { dynamic: 'recent', label: 'Open Recent' },
      '-',
      'save',
      'saveAs',
      'autoSave',
      '-',
      { label: 'Export', items: ['exportDocx', 'exportHtml', 'exportMarkdown', 'exportBibtex', '-', 'exportPdf'] },
      '-',
      'projectProps',
      'revealProject',
      '-',
      'closeProject',
      ...(isMac ? [] : ['-', 'exit']),
    ],
  },
  {
    id: 'edit',
    label: 'Edit',
    items: ['undo', 'redo', '-', 'cut', 'copy', 'paste', 'selectAll', '-', 'find', 'search', '-', 'rename', 'delete', ...(isMac ? [] : ['-', 'preferences'])],
  },
  {
    id: 'insert',
    label: 'Insert',
    items: ['importPdf', 'importHtml', 'importImage', 'addWebsite', 'importZotero', '-', 'newFolder', 'newNotePage', '-', 'newNote'],
  },
  {
    id: 'annotate',
    label: 'Annotate',
    items: [
      'highlight',
      'highlightNote',
      'addToNotes',
      '-',
      { label: 'Tool', items: ['toolSelect', 'toolHighlight', 'toolHighlightNote', 'toolNote', 'toolArea'] },
      { label: 'Highlight Colour', items: COLOR_NAMES.map((c) => `color-${c}`) },
    ],
  },
  {
    id: 'view',
    label: 'View',
    items: [
      'toggleTree',
      'toggleViewer',
      'toggleNotes',
      'toggleRibbon',
      '-',
      'zoomIn',
      'zoomOut',
      'fitWidth',
      'fitPage',
      'actualSize',
      '-',
      'goToNotes',
      'goToPlace',
      '-',
      { label: 'Theme', items: ['themeLight', 'themeDark', 'themeSystem'] },
      'darkPages',
      'fullScreen',
    ],
  },
  {
    id: 'help',
    label: 'Help',
    items: [
      'help',
      'gettingStarted',
      'shortcuts',
      'sample',
      '-',
      'website',
      'downloads',
      'reportProblem',
      ...(isMac ? [] : ['-', 'about']),
      ...(import.meta.env.DEV ? ['-', 'devtools'] : []),
    ],
  },
]

function recentItems(): MenuItem[] {
  const recent = ui().settings?.recent ?? []
  if (!recent.length) return [{ label: 'No recent projects', disabled: true }]
  return recent.slice(0, 10).map((r) => ({
    label: r.name,
    icon: createElement(FileText, { size: 14 }),
    onClick: () => void openProject(r.path),
  }))
}

/** A menu's items, ready to draw, with what is checked and enabled right now. */
export function resolveItems(items: Entry[]): MenuItem[] {
  const out: MenuItem[] = []
  for (const it of items) {
    if (it === '-') out.push({ separator: true })
    else if (typeof it === 'string') {
      const c = commands[it]
      if (!c) continue
      out.push({
        id: it,
        label: c.label,
        shortcut: c.shortcut,
        checked: c.checked?.(),
        disabled: c.enabled ? !c.enabled() : false,
        onClick: () => runCommand(it),
      })
    } else if ('dynamic' in it) out.push({ label: it.label, items: recentItems() })
    else out.push({ label: it.label, items: resolveItems(it.items) })
  }
  return out
}

/** The menus for a Mac's menu bar: plain data, with the id of each command. */
export function nativeMenus() {
  const strip = (items: MenuItem[]): unknown[] =>
    items.map((i) =>
      i.separator
        ? { separator: true }
        : i.items
          ? { label: i.label, items: strip(i.items) }
          : { id: i.id ?? `recent:${i.label}`, label: i.label, shortcut: i.shortcut, enabled: !i.disabled, checked: i.checked },
    )
  return MENUS.map((m) => ({ id: m.id, label: m.label, items: strip(resolveItems(m.items)) }))
}

/** A command chosen from the Mac menu bar. */
export function runNativeCommand(id: string) {
  if (id.startsWith('recent:')) {
    const name = id.slice('recent:'.length)
    const r = ui().settings?.recent.find((x) => x.name === name)
    if (r) void openProject(r.path)
    return
  }
  runCommand(id)
}
