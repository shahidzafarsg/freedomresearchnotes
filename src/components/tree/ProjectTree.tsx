import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Copy,
  ExternalLink,
  FilePlus2,
  FileText,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  Info,
  Library,
  Link2,
  NotepadText,
  PanelLeftClose,
  Pencil,
  RotateCcw,
  SortAsc,
  Trash2,
  Upload,
} from 'lucide-react'
import type { Item } from '../../types'
import { call, isMac, pathForFile } from '../../lib/api'
import { apaReferenceText } from '../../lib/citation'
import { copyText, plural } from '../../lib/util'
import { useProject } from '../../store/project'
import { type MenuItem, openDialog, setLayout, showContextMenu, toast, useUi } from '../../store/ui'
import {
  deleteForever,
  importPaths,
  moveItems,
  newFolder,
  newNotePage,
  openProject,
  pickImport,
  renameItem,
  restoreItems,
  setExpanded,
  sortFolder,
  trashItems,
} from '../../store/actions'
import ItemIcon from '../ui/ItemIcon'
import Logo from '../ui/Logo'

interface Row {
  item: Item
  depth: number
}

type DropPos = 'before' | 'after' | 'inside'
const ROOT = '__root'
const TRASH = '__trash'

function flatten(items: Item[], expanded: Record<string, boolean>, parent: string | null, depth: number, out: Row[], trashed: boolean) {
  for (const item of items) {
    if (item.parent !== parent) continue
    if (!trashed && item.trashed) continue
    out.push({ item, depth })
    if (item.type === 'folder' && expanded[item.id]) flatten(items, expanded, item.id, depth + 1, out, true)
  }
}

function exportMenu(scope: { kind: 'item' | 'folder' | 'project'; id?: string }, pdf: boolean): MenuItem[] {
  const open = (format: string) => () => openDialog('export', { format, scope })
  return [
    { label: 'Word Document…', onClick: open('docx') },
    { label: 'Web Page…', onClick: open('html') },
    { label: 'Markdown…', onClick: open('markdown') },
    { label: 'BibTeX with Notes…', onClick: open('bibtex') },
    ...(pdf ? [{ separator: true }, { label: 'PDF with Highlights…', onClick: open('pdf') }] : []),
  ]
}

/** The project's folders and sources, with the Trash at the bottom. */
export default function ProjectTree() {
  const manifest = useProject((s) => s.manifest)
  const notes = useProject((s) => s.notes)
  const expanded = useUi((s) => s.expanded)
  const selection = useUi((s) => s.selection)
  const openItemId = useUi((s) => s.openItemId)
  const renaming = useUi((s) => s.renaming)
  const [focused, setFocused] = useState(false)
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)
  const list = useRef<HTMLDivElement>(null)

  const items = useMemo(() => manifest?.items ?? [], [manifest])
  const rows = useMemo(() => {
    const out: Row[] = []
    flatten(items, expanded, null, 1, out, false)
    return out
  }, [items, expanded])
  const trashRoots = useMemo(() => items.filter((i) => i.trashed), [items])
  const trashRows = useMemo(() => {
    if (!trashOpen) return []
    const out: Row[] = []
    for (const t of trashRoots) {
      out.push({ item: t, depth: 1 })
      if (t.type === 'folder' && expanded[t.id]) flatten(items, expanded, t.id, 2, out, true)
    }
    return out
  }, [trashOpen, trashRoots, items, expanded])

  const count = (item: Item) => notes[item.id]?.entries.filter((e) => e.listed).length ?? 0

  // Keep the selected row in view when it changes from elsewhere (search, import).
  useEffect(() => {
    const id = selection[selection.length - 1]
    if (!id) return
    list.current?.querySelector(`[data-row="${id}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selection])

  if (!manifest) return null

  // -- selecting and opening -------------------------------------------------------------------

  const visible = [...rows, ...trashRows]

  const click = (e: MouseEvent, item: Item) => {
    const multi = isMac ? e.metaKey : e.ctrlKey
    if (multi) {
      useUi.setState((s) => ({
        selection: s.selection.includes(item.id) ? s.selection.filter((x) => x !== item.id) : [...s.selection, item.id],
        anchor: item.id,
      }))
      return
    }
    if (e.shiftKey && useUi.getState().anchor) {
      const a = visible.findIndex((r) => r.item.id === useUi.getState().anchor)
      const b = visible.findIndex((r) => r.item.id === item.id)
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a]
        useUi.setState({ selection: visible.slice(lo, hi + 1).map((r) => r.item.id) })
        return
      }
    }
    useUi.setState({ selection: [item.id], anchor: item.id, openItemId: item.trashed ? useUi.getState().openItemId : item.id })
    if (item.type === 'folder' && !expanded[item.id] && !item.trashed) setExpanded(item.id, true)
  }

  const onKey = (e: KeyboardEvent) => {
    if (renaming) return
    const current = selection[selection.length - 1]
    const i = visible.findIndex((r) => r.item.id === current)
    const go = (idx: number) => {
      const row = visible[Math.max(0, Math.min(visible.length - 1, idx))]
      if (!row) return
      useUi.setState({ selection: [row.item.id], anchor: row.item.id, openItemId: row.item.trashed ? useUi.getState().openItemId : row.item.id })
    }
    const item = i >= 0 ? visible[i].item : null
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i < 0 ? 0 : i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(visible.length - 1)
    else if (e.key === 'ArrowRight' && item?.type === 'folder') {
      if (!expanded[item.id]) setExpanded(item.id, true)
      else go(i + 1)
    } else if (e.key === 'ArrowLeft' && item) {
      if (item.type === 'folder' && expanded[item.id]) setExpanded(item.id, false)
      else if (item.parent) go(visible.findIndex((r) => r.item.id === item.parent))
    } else if (e.key === 'Enter' && item) {
      if (item.type === 'folder') setExpanded(item.id, !expanded[item.id])
      else useUi.setState({ openItemId: item.id })
    } else if ((e.key === 'Delete' || (isMac && e.key === 'Backspace')) && selection.length) {
      if (trashRows.some((r) => selection.includes(r.item.id))) void deleteForever(selection)
      else trashItems(selection)
    } else if (e.key === 'F2' && item) useUi.setState({ renaming: item.id })
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  // -- dragging -----------------------------------------------------------------------------------

  const dragStart = (e: DragEvent, item: Item) => {
    const ids = selection.includes(item.id) ? selection : [item.id]
    if (!selection.includes(item.id)) useUi.setState({ selection: [item.id], anchor: item.id })
    e.dataTransfer.setData('application/x-frn-items', JSON.stringify(ids))
    e.dataTransfer.effectAllowed = 'move'
  }

  const positionFor = (e: DragEvent, item: Item | null): DropPos => {
    if (!item) return 'inside'
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    const external = e.dataTransfer.types.includes('Files')
    if (item.type === 'folder') return external ? 'inside' : y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside'
    return y < 0.5 ? 'before' : 'after'
  }

  const dragOver = (e: DragEvent, item: Item | null, id: string) => {
    const internal = e.dataTransfer.types.includes('application/x-frn-items')
    const external = e.dataTransfer.types.includes('Files')
    if (!internal && !external) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = internal ? 'move' : 'copy'
    const pos = id === TRASH ? 'inside' : positionFor(e, item)
    if (drop?.id !== id || drop.pos !== pos) setDrop({ id, pos })
  }

  const dropOn = (e: DragEvent, item: Item | null, id: string) => {
    e.preventDefault()
    e.stopPropagation()
    const pos = drop?.pos ?? 'inside'
    setDrop(null)
    // Where it goes: into a folder, or beside an item in that item's folder.
    let parent: string | null = null
    let before: string | null = null
    if (item) {
      if (pos === 'inside' && item.type === 'folder') parent = item.id
      else {
        parent = item.parent
        if (pos === 'before') before = item.id
        else {
          const siblings = items.filter((i) => i.parent === item.parent && !i.trashed)
          const at = siblings.findIndex((i) => i.id === item.id)
          before = siblings[at + 1]?.id ?? null
        }
      }
    }
    const data = e.dataTransfer.getData('application/x-frn-items')
    if (data) {
      const ids = JSON.parse(data) as string[]
      if (id === TRASH) trashItems(ids)
      else moveItems(ids, parent, before)
      return
    }
    const files = Array.from(e.dataTransfer.files)
    const paths = files.map(pathForFile).filter(Boolean)
    const project = paths.find((p) => p.toLowerCase().endsWith('.frnotes'))
    if (project) void openProject(project)
    else if (paths.length) void importPaths(paths, parent)
  }

  // -- right-click menus ------------------------------------------------------------------------------

  const folderMenu = (folderId: string | null): MenuItem[] => [
    { label: 'New Folder', icon: <FolderPlus size={14} />, onClick: () => newFolder(folderId) },
    { label: 'New Note Page', icon: <NotepadText size={14} />, onClick: () => void newNotePage(folderId) },
    { separator: true },
    { label: 'Import PDF…', icon: <FileText size={14} />, onClick: () => void pickImport('pdf', folderId) },
    { label: 'Import Web Page…', icon: <Globe size={14} />, onClick: () => void pickImport('html', folderId) },
    { label: 'Import Picture…', icon: <ImageIcon size={14} />, onClick: () => void pickImport('image', folderId) },
    { label: 'Add Website…', icon: <Link2 size={14} />, onClick: () => openDialog('website', { parent: folderId }) },
    { label: 'Import from Zotero…', icon: <Library size={14} />, onClick: () => openDialog('zotero', { mode: 'into', parent: folderId }) },
    { separator: true },
    { label: 'Sort by Name', icon: <SortAsc size={14} />, onClick: () => sortFolder(folderId) },
  ]

  const menuFor = (e: MouseEvent, item: Item | null, where: 'root' | 'item' | 'trash' | 'trashHead') => {
    e.preventDefault()
    e.stopPropagation()
    if (item && !selection.includes(item.id)) useUi.setState({ selection: [item.id], anchor: item.id })
    const many = item && selection.includes(item.id) && selection.length > 1 ? selection : null
    let menu: MenuItem[] = []
    if (where === 'trashHead') {
      menu = [
        { label: 'Restore Everything', icon: <RotateCcw size={14} />, disabled: !trashRoots.length, onClick: () => restoreItems(trashRoots.map((i) => i.id)) },
        { label: 'Empty Trash…', icon: <Trash2 size={14} />, danger: true, disabled: !trashRoots.length, onClick: () => void deleteForever() },
      ]
    } else if (where === 'trash' && item) {
      const ids = many ?? [item.id]
      menu = [
        { label: 'Restore', icon: <RotateCcw size={14} />, onClick: () => restoreItems(ids) },
        { label: 'Delete for Good…', icon: <Trash2 size={14} />, danger: true, onClick: () => void deleteForever(ids) },
      ]
    } else if (where === 'root') {
      menu = [
        ...folderMenu(null),
        { separator: true },
        { label: 'Export Project Notes', items: exportMenu({ kind: 'project' }, false) },
        { label: 'Collapse All Folders', icon: <ChevronsDownUp size={14} />, onClick: () => useUi.setState({ expanded: {} }) },
        { separator: true },
        { label: 'Project Properties…', icon: <Info size={14} />, onClick: () => openDialog('projectProps') },
        { label: isMac ? 'Show in Finder' : 'Show in Explorer', icon: <ExternalLink size={14} />, onClick: () => void call('project:reveal') },
      ]
    } else if (many) {
      menu = [
        { label: `Move ${plural(many.length, 'Item')} to the Trash`, icon: <Trash2 size={14} />, danger: true, shortcut: 'Del', onClick: () => trashItems(many) },
      ]
    } else if (item?.type === 'folder') {
      menu = [
        ...folderMenu(item.id),
        { separator: true },
        { label: 'Rename', icon: <Pencil size={14} />, shortcut: 'F2', onClick: () => useUi.setState({ renaming: item.id }) },
        { label: 'Export Folder Notes', items: exportMenu({ kind: 'folder', id: item.id }, false) },
        { separator: true },
        { label: 'Move to the Trash', icon: <Trash2 size={14} />, danger: true, shortcut: 'Del', onClick: () => trashItems([item.id]) },
      ]
    } else if (item) {
      const isPdf = !!item.file?.toLowerCase().endsWith('.pdf')
      menu = [
        { label: 'Open', onClick: () => useUi.setState({ openItemId: item.id }) },
        { label: 'Rename', icon: <Pencil size={14} />, shortcut: 'F2', onClick: () => useUi.setState({ renaming: item.id }) },
        { label: 'Details…', icon: <Info size={14} />, onClick: () => openDialog('details', { id: item.id }) },
        { separator: true },
        { label: 'Export Notes', items: exportMenu({ kind: 'item', id: item.id }, isPdf) },
        {
          label: 'Copy Reference',
          icon: <Copy size={14} />,
          onClick: () => void copyText(apaReferenceText(item)).then(() => toast('Reference copied', { ms: 1500 })),
        },
        ...(item.file
          ? [
              { separator: true },
              { label: 'Open in Another App', icon: <ExternalLink size={14} />, onClick: () => void call('project:openExternally', item.file).catch((err) => toast(String(err.message ?? err), { tone: 'error' })) },
              { label: isMac ? 'Show in Finder' : 'Show in Explorer', icon: <ExternalLink size={14} />, onClick: () => void call('project:reveal', item.file) },
            ]
          : []),
        { separator: true },
        { label: 'Move to the Trash', icon: <Trash2 size={14} />, danger: true, shortcut: 'Del', onClick: () => trashItems([item.id]) },
      ]
    }
    showContextMenu(e.clientX, e.clientY, menu)
  }

  // -- drawing ------------------------------------------------------------------------------------------

  const rowView = (row: Row, inTrash: boolean) => {
    const { item, depth } = row
    const selected = selection.includes(item.id)
    const isOpen = openItemId === item.id
    const d = drop?.id === item.id ? drop.pos : null
    const n = item.type === 'folder' ? 0 : count(item)
    return (
      <div
        key={item.id}
        data-row={item.id}
        role="treeitem"
        aria-selected={selected}
        aria-expanded={item.type === 'folder' ? !!expanded[item.id] : undefined}
        draggable={renaming !== item.id}
        onDragStart={(e) => dragStart(e, item)}
        onDragOver={(e) => dragOver(e, item, item.id)}
        onDragLeave={() => setDrop((cur) => (cur?.id === item.id ? null : cur))}
        onDrop={(e) => dropOn(e, item, item.id)}
        onClick={(e) => click(e, item)}
        onDoubleClick={() => {
          if (item.type === 'folder') setExpanded(item.id, !expanded[item.id])
        }}
        onContextMenu={(e) => menuFor(e, item, inTrash ? 'trash' : 'item')}
        className={`tree-row ${selected ? 'selected' : ''} ${focused ? 'focused' : ''} ${isOpen ? 'open-item' : ''} ${d ? `drop-${d}` : ''} ${inTrash ? 'opacity-75' : ''}`}
        style={{ paddingLeft: 4 + depth * 14 }}
        title={item.type === 'folder' ? item.name : `${item.meta?.title || item.name}${item.file ? `\n${item.file}` : ''}`}
      >
        {item.type === 'folder' ? (
          <button
            type="button"
            tabIndex={-1}
            className="grid h-4 w-4 flex-none place-items-center rounded text-muted hover:text-fg"
            onClick={(e) => {
              e.stopPropagation()
              setExpanded(item.id, !expanded[item.id])
            }}
            aria-label={expanded[item.id] ? 'Collapse' : 'Expand'}
          >
            {expanded[item.id] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="w-4 flex-none" />
        )}
        <ItemIcon item={item} open={item.type === 'folder' && !!expanded[item.id]} />
        {renaming === item.id ? (
          <RenameInput item={item} />
        ) : (
          <span className="tree-name">{item.name}</span>
        )}
        {n > 0 && renaming !== item.id && (
          <span className="tree-count" title={plural(n, 'note')}>
            {n}
          </span>
        )}
      </div>
    )
  }

  const empty = rows.length === 0

  return (
    <>
      <div className="panel-head">
        <span className="panel-title flex-1">Project</span>
        <button type="button" className="icon-btn" title="New folder" onClick={() => newFolder()}>
          <FolderPlus size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Import"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            showContextMenu(r.left, r.bottom + 4, [
              { label: 'PDF Documents…', icon: <FileText size={14} />, shortcut: 'Ctrl+I', onClick: () => void pickImport('pdf') },
              { label: 'Web Pages (HTML)…', icon: <Globe size={14} />, onClick: () => void pickImport('html') },
              { label: 'Pictures…', icon: <ImageIcon size={14} />, onClick: () => void pickImport('image') },
              { label: 'Website…', icon: <Link2 size={14} />, shortcut: 'Ctrl+L', onClick: () => openDialog('website') },
              { separator: true },
              { label: 'From Zotero…', icon: <Library size={14} />, onClick: () => openDialog('zotero', { mode: 'into' }) },
              { label: 'New Note Page', icon: <NotepadText size={14} />, onClick: () => void newNotePage() },
            ])
          }}
        >
          <Upload size={16} />
        </button>
        <button type="button" className="icon-btn" title="Hide the project panel" onClick={() => setLayout({ treeOpen: false })}>
          <PanelLeftClose size={16} />
        </button>
      </div>

      <div
        ref={list}
        data-tree
        role="tree"
        aria-label="Project"
        aria-multiselectable
        tabIndex={0}
        className="thin-scroll min-h-0 flex-1 overflow-y-auto py-1.5 outline-none"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKey}
        onDragOver={(e) => dragOver(e, null, ROOT)}
        onDrop={(e) => dropOn(e, null, ROOT)}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null)
        }}
        onContextMenu={(e) => menuFor(e, null, 'root')}
        onClick={(e) => {
          if (e.target === e.currentTarget) useUi.setState({ selection: [] })
        }}
      >
        <div
          className={`tree-row mb-0.5 ${drop?.id === ROOT ? 'drop-inside' : ''}`}
          style={{ paddingLeft: 8 }}
          onDragOver={(e) => dragOver(e, null, ROOT)}
          onDrop={(e) => dropOn(e, null, ROOT)}
          onContextMenu={(e) => menuFor(e, null, 'root')}
          onClick={() => useUi.setState({ selection: [], openItemId: null })}
          title={manifest.name}
        >
          <Logo size={16} className="flex-none" />
          <span className="tree-name font-semibold">{manifest.name}</span>
        </div>

        {rows.map((r) => rowView(r, false))}

        {empty && (
          <div className="mx-3 mt-3 rounded-lg border border-dashed border-line2 p-4 text-center text-[12.5px] text-muted">
            <FilePlus2 size={22} className="mx-auto mb-2 text-faint" />
            Drop PDFs, web pages or pictures here, or use <b className="text-fg2">Import</b> above. Folders keep things in order.
          </div>
        )}

        <div className="mt-3 border-t border-line pt-1.5">
          <div
            className={`tree-row text-muted ${drop?.id === TRASH ? 'drop-inside' : ''}`}
            style={{ paddingLeft: 8 }}
            onClick={() => setTrashOpen((o) => !o)}
            onDragOver={(e) => dragOver(e, null, TRASH)}
            onDrop={(e) => dropOn(e, null, TRASH)}
            onContextMenu={(e) => menuFor(e, null, 'trashHead')}
            title="Deleted items stay here, with their notes, until the Trash is emptied"
          >
            {trashOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <Trash2 size={15} className="flex-none" />
            <span className="tree-name">Trash</span>
            {trashRoots.length > 0 && <span className="tree-count">{trashRoots.length}</span>}
          </div>
          {trashRows.map((r) => rowView(r, true))}
          {trashOpen && trashRoots.length === 0 && <div className="px-9 py-1 text-[12px] text-faint">The Trash is empty.</div>}
        </div>
      </div>
    </>
  )
}

function RenameInput({ item }: { item: Item }) {
  const [value, setValue] = useState(item.name)
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const commit = (save: boolean) => {
    if (done.current) return
    done.current = true
    if (save) void renameItem(item.id, value)
    else useUi.setState({ renaming: null })
    // Back to the tree, so the keyboard keeps working there.
    setTimeout(() => document.querySelector<HTMLElement>('[data-tree]')?.focus(), 0)
  }
  return (
    <input
      ref={ref}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') commit(true)
        else if (e.key === 'Escape') commit(false)
      }}
      onBlur={() => commit(true)}
      className="field h-[22px] min-w-0 flex-1 px-1.5 text-[13px]"
      aria-label="New name"
    />
  )
}
