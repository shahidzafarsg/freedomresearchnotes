import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowDownUp, Filter, Info, MoreHorizontal, PanelRightClose, Plus, Search, X } from 'lucide-react'
import type { ColorName, Entry, Item } from '../../types'
import { COLORS, COLOR_NAMES, colorLabel } from '../../lib/colors'
import { authorYear, displayTitle, locationLabel } from '../../lib/citation'
import { fold, htmlToText, plural } from '../../lib/util'
import { terms } from '../../lib/search'
import { readingOrder } from '../../lib/export/gather'
import { useProject } from '../../store/project'
import { addOwnNote, selectItem } from '../../store/actions'
import { openDialog, setLayout, showContextMenu, useUi } from '../../store/ui'
import ItemIcon from '../ui/ItemIcon'
import NoteCard from './NoteCard'

type Order = 'place' | 'newest' | 'oldest' | 'colour'

const ORDER_LABELS: Record<Order, string> = {
  place: 'In document order',
  newest: 'Newest first',
  oldest: 'Oldest first',
  colour: 'By colour',
}

function useFilters() {
  const [text, setText] = useState('')
  const [colors, setColors] = useState<ColorName[]>([])
  const [order, setOrder] = useState<Order>('place')
  const [highlights, setHighlights] = useState(false)
  const apply = useCallback(
    (entries: Entry[]) => {
      let list = entries.filter((e) => e.listed || highlights)
      if (colors.length) list = list.filter((e) => colors.includes(e.color))
      const words = terms(text)
      if (words.length) {
        list = list.filter((e) => {
          const hay = fold([e.quote ?? '', htmlToText(e.comment), e.tags.join(' '), locationLabel(e)].join(' '))
          return words.every((w) => hay.includes(w))
        })
      }
      if (order === 'place') return readingOrder(list)
      if (order === 'newest') return [...list].sort((a, b) => b.created.localeCompare(a.created))
      if (order === 'oldest') return [...list].sort((a, b) => a.created.localeCompare(b.created))
      return [...list].sort((a, b) => COLOR_NAMES.indexOf(a.color) - COLOR_NAMES.indexOf(b.color))
    },
    [text, colors, order, highlights],
  )
  const clear = () => {
    setText('')
    setColors([])
  }
  return { text, setText, colors, setColors, order, setOrder, highlights, setHighlights, apply, clear, active: !!text.trim() || colors.length > 0 }
}

function FilterBar({ f, labels }: { f: ReturnType<typeof useFilters>; labels?: Partial<Record<ColorName, string>> }) {
  return (
    <div className="flex flex-none items-center gap-1.5 border-b border-line px-2.5 py-1.5">
      <div className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md border border-line bg-panel2 px-2 focus-within:border-accent2">
        <Search size={13} className="flex-none text-muted" />
        <input value={f.text} onChange={(e) => f.setText(e.target.value)} placeholder="Filter these notes" className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none" aria-label="Filter these notes" />
        {f.text && (
          <button type="button" className="text-muted hover:text-fg" onClick={() => f.setText('')} aria-label="Clear the filter">
            <X size={13} />
          </button>
        )}
      </div>
      <button
        type="button"
        className="icon-btn"
        title="Show notes of some colours only"
        aria-pressed={f.colors.length > 0}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          showContextMenu(r.left, r.bottom + 4, [
            ...COLOR_NAMES.map((c) => ({
              label: colorLabel(c, labels),
              checked: f.colors.includes(c),
              icon: <span className="block h-3 w-3 rounded-full" style={{ background: COLORS[c].line }} />,
              onClick: () => f.setColors(f.colors.includes(c) ? f.colors.filter((x) => x !== c) : [...f.colors, c]),
            })),
            { separator: true },
            { label: 'Include Highlights Not in the Notes', checked: f.highlights, onClick: () => f.setHighlights(!f.highlights) },
            { label: 'Show All Colours', disabled: !f.colors.length, onClick: () => f.setColors([]) },
          ])
        }}
      >
        <Filter size={15} />
      </button>
      <button
        type="button"
        className="icon-btn"
        title={`Order: ${ORDER_LABELS[f.order]}`}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          showContextMenu(
            r.left,
            r.bottom + 4,
            (Object.keys(ORDER_LABELS) as Order[]).map((o) => ({ label: ORDER_LABELS[o], checked: f.order === o, onClick: () => f.setOrder(o) })),
          )
        }}
      >
        <ArrowDownUp size={15} />
      </button>
    </div>
  )
}

/** The notes of the open source; for a folder, every note in it, grouped by source. */
export default function NotesPanel() {
  const openItemId = useUi((s) => s.openItemId)
  const manifest = useProject((s) => s.manifest)
  const item = manifest?.items.find((i) => i.id === openItemId)
  const notes = useProject((s) => s.notes)
  const allTags = useMemo(() => [...new Set(Object.values(notes).flatMap((d) => d.entries.flatMap((e) => e.tags)))].sort(), [notes])
  if (!manifest) return null
  return (
    <>
      {item && item.type !== 'folder' ? <SourceNotes key={item.id} item={item} /> : <FolderNotes key={item?.id ?? 'root'} folder={item ?? null} />}
      <datalist id="frn-tags">
        {allTags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </>
  )
}

function useFocusHandling(list: RefObject<HTMLDivElement | null>, visibleIds: string[], reveal: (entry: Entry) => void, entries: Entry[]) {
  const focusRequest = useUi((s) => s.focusRequest)
  const [flash, setFlash] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  useEffect(() => {
    if (!focusRequest) return
    const entry = entries.find((e) => e.id === focusRequest.entryId)
    if (!entry) return
    if (!visibleIds.includes(entry.id)) reveal(entry)
    if (focusRequest.edit) setEditing(entry.id)
    useUi.setState({ focusRequest: null, activeEntryId: entry.id })
    const show = () => {
      const el = list.current?.querySelector(`[data-entry="${entry.id}"]`)
      el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      setFlash(entry.id)
      setTimeout(() => setFlash((f) => (f === entry.id ? null : f)), 1500)
    }
    requestAnimationFrame(() => requestAnimationFrame(show))
  }, [focusRequest, entries, visibleIds, reveal, list])
  const doneEditing = useCallback(() => setEditing(null), [])
  return { flash, editing, doneEditing }
}

function SourceNotes({ item }: { item: Item }) {
  const doc = useProject((s) => s.notes[item.id])
  const labels = useProject((s) => s.manifest?.colorLabels)
  const activeEntryId = useUi((s) => s.activeEntryId)
  const f = useFilters()
  const list = useRef<HTMLDivElement>(null)
  const all = useMemo(() => doc?.entries ?? [], [doc])
  const shown = useMemo(() => f.apply(all), [f, all])
  const ids = useMemo(() => shown.map((e) => e.id), [shown])
  const reveal = useCallback(
    (e: Entry) => {
      f.clear()
      if (!e.listed) f.setHighlights(true)
    },
    [f],
  )
  const { flash, editing, doneEditing } = useFocusHandling(list, ids, reveal, all)
  const listed = all.filter((e) => e.listed).length
  const highlightsOnly = all.filter((e) => !e.listed && e.highlight).length
  const meta = item.meta
  const sub = [authorYear(item) !== displayTitle(item) ? authorYear(item) : '', meta?.publication].filter(Boolean).join(' · ')

  return (
    <>
      <div className="panel-head">
        <span className="panel-title flex-1">Notes</span>
        <button type="button" className="btn btn-sm btn-primary" title="A note of your own on the page you are reading (Ctrl+N)" onClick={() => addOwnNote(item.id)}>
          <Plus size={14} /> Note
        </button>
        <button
          type="button"
          className="icon-btn"
          title="More"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            showContextMenu(r.right - 230, r.bottom + 4, [
              { label: 'Details of This Source…', icon: <Info size={14} />, onClick: () => openDialog('details', { id: item.id }) },
              { separator: true },
              { label: 'Export These Notes to Word…', onClick: () => openDialog('export', { format: 'docx', scope: { kind: 'item', id: item.id } }) },
              { label: 'Export as a Web Page…', onClick: () => openDialog('export', { format: 'html', scope: { kind: 'item', id: item.id } }) },
              { label: 'Export as Markdown…', onClick: () => openDialog('export', { format: 'markdown', scope: { kind: 'item', id: item.id } }) },
              { label: 'Export as BibTeX with Notes…', onClick: () => openDialog('export', { format: 'bibtex', scope: { kind: 'item', id: item.id } }) },
              ...(item.file?.toLowerCase().endsWith('.pdf') ? [{ label: 'Export the PDF with Highlights…', onClick: () => openDialog('export', { format: 'pdf', scope: { kind: 'item', id: item.id } }) }] : []),
            ])
          }}
        >
          <MoreHorizontal size={16} />
        </button>
        <button type="button" className="icon-btn" title="Hide the notes panel" onClick={() => setLayout({ notesOpen: false })}>
          <PanelRightClose size={16} />
        </button>
      </div>

      <button type="button" className="flex-none border-b border-line px-3.5 py-2.5 text-left hover:bg-hover" title="Details of this source" onClick={() => openDialog('details', { id: item.id })}>
        <div className="flex items-start gap-2">
          <ItemIcon item={item} size={15} />
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 text-[13px] leading-snug font-semibold">{displayTitle(item)}</div>
            {sub && <div className="mt-0.5 truncate text-[11.5px] text-muted">{sub}</div>}
          </div>
        </div>
      </button>

      {all.length > 0 && <FilterBar f={f} labels={labels} />}

      <div ref={list} className="thin-scroll min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
        {all.length === 0 && (
          <div className="px-3 py-8 text-center text-[12.5px] leading-relaxed text-muted">
            <p className="mb-2 font-medium text-fg2">No notes yet</p>
            {item.type === 'note' ? (
              <p>Write on the note page, or add notes here with the Note button. Each note can have its own place, such as a page of a printed book.</p>
            ) : (
              <p>
                Select text in the document and choose <b>Highlight + Note</b> or <b>Add to Notes</b>, or right-click it. Each note keeps its page and paragraph. Press <b>Ctrl+N</b> for a note of your own.
              </p>
            )}
          </div>
        )}
        {all.length > 0 && shown.length === 0 && (
          <div className="px-3 py-6 text-center text-[12.5px] text-muted">
            No notes match.{' '}
            <button type="button" className="text-accent hover:underline" onClick={f.clear}>
              Show all
            </button>
          </div>
        )}
        {shown.map((e) => (
          <NoteCard key={e.id} item={item} entry={e} active={e.id === activeEntryId} flash={e.id === flash} edit={e.id === editing} onEdited={doneEditing} labels={labels} />
        ))}
      </div>
      {all.length > 0 && (
        <div className="flex-none border-t border-line px-3 py-1 text-[11px] text-muted">
          {plural(listed, 'note')}
          {highlightsOnly > 0 && ` · ${plural(highlightsOnly, 'highlight')} not in the notes`}
          {f.active && ` · ${shown.length} shown`}
        </div>
      )}
    </>
  )
}

function FolderNotes({ folder }: { folder: Item | null }) {
  const manifest = useProject((s) => s.manifest)
  const notes = useProject((s) => s.notes)
  const labels = manifest?.colorLabels
  const activeEntryId = useUi((s) => s.activeEntryId)
  const f = useFilters()
  const list = useRef<HTMLDivElement>(null)

  const sources = useMemo(() => {
    const out: Item[] = []
    const items = manifest?.items ?? []
    const walk = (pid: string | null) => {
      for (const i of items) {
        if (i.parent !== pid || i.trashed) continue
        if (i.type === 'folder') walk(i.id)
        else out.push(i)
      }
    }
    walk(folder?.id ?? null)
    return out
  }, [manifest, folder])

  const groups = useMemo(
    () => sources.map((s) => ({ item: s, entries: f.apply(notes[s.id]?.entries ?? []) })).filter((g) => g.entries.length),
    [sources, notes, f],
  )
  const all = useMemo(() => sources.flatMap((s) => notes[s.id]?.entries ?? []), [sources, notes])
  const ids = useMemo(() => groups.flatMap((g) => g.entries.map((e) => e.id)), [groups])
  const reveal = useCallback(() => f.clear(), [f])
  const { flash, editing, doneEditing } = useFocusHandling(list, ids, reveal, all)
  const total = all.filter((e) => e.listed).length

  return (
    <>
      <div className="panel-head">
        <span className="panel-title flex-1 truncate">{folder ? `Notes in ${folder.name}` : 'All notes'}</span>
        <button
          type="button"
          className="icon-btn"
          title="Export these notes"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const scope = folder ? { kind: 'folder', id: folder.id } : { kind: 'project' }
            showContextMenu(r.right - 220, r.bottom + 4, [
              { label: 'Export to Word…', onClick: () => openDialog('export', { format: 'docx', scope }) },
              { label: 'Export as a Web Page…', onClick: () => openDialog('export', { format: 'html', scope }) },
              { label: 'Export as Markdown…', onClick: () => openDialog('export', { format: 'markdown', scope }) },
              { label: 'Export as BibTeX with Notes…', onClick: () => openDialog('export', { format: 'bibtex', scope }) },
            ])
          }}
        >
          <MoreHorizontal size={16} />
        </button>
        <button type="button" className="icon-btn" title="Hide the notes panel" onClick={() => setLayout({ notesOpen: false })}>
          <PanelRightClose size={16} />
        </button>
      </div>
      {total > 0 && <FilterBar f={f} labels={labels} />}
      <div ref={list} className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2.5">
        {total === 0 && (
          <div className="px-3 py-8 text-center text-[12.5px] leading-relaxed text-muted">
            <p className="mb-2 font-medium text-fg2">{folder ? 'No notes in this folder yet' : 'No notes in this project yet'}</p>
            <p>Open a document from the project panel to read it and take notes. All the notes of a folder are gathered here.</p>
          </div>
        )}
        {groups.map((g) => (
          <div key={g.item.id} className="mb-4">
            <button
              type="button"
              className="sticky top-0 z-10 -mx-2.5 mb-1.5 flex w-[calc(100%+20px)] items-center gap-2 border-b border-line bg-panel/95 px-3 py-1.5 text-left backdrop-blur"
              onClick={() => selectItem(g.item.id)}
              title="Open this source"
            >
              <ItemIcon item={g.item} size={14} />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{displayTitle(g.item)}</span>
              <span className="text-[11px] text-muted">{g.entries.length}</span>
            </button>
            <div className="space-y-2">
              {g.entries.map((e) => (
                <NoteCard key={e.id} item={g.item} entry={e} active={e.id === activeEntryId} flash={e.id === flash} edit={e.id === editing} onEdited={doneEditing} labels={labels} />
              ))}
            </div>
          </div>
        ))}
      </div>
      {total > 0 && (
        <div className="flex-none border-t border-line px-3 py-1 text-[11px] text-muted">
          {plural(total, 'note')} in {plural(groups.length, 'source')}
        </div>
      )}
    </>
  )
}
