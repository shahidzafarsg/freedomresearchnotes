import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Highlighter,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  Plus,
  Search,
  SquarePen,
  X,
} from 'lucide-react'
import type { ColorName } from '../../types'
import { COLORS, COLOR_NAMES } from '../../lib/colors'
import { shortcutLabel } from '../../lib/api'
import { type Tool, showContextMenu, updateSettings, useUi } from '../../store/ui'
import { useProject } from '../../store/project'

const TOOLS: { tool: Tool; icon: typeof MousePointer2; label: string }[] = [
  { tool: 'select', icon: MousePointer2, label: 'Select text, then choose what to do with it' },
  { tool: 'highlight', icon: Highlighter, label: 'Highlight: text you select is highlighted' },
  { tool: 'highlightNote', icon: SquarePen, label: 'Highlight and add to notes' },
  { tool: 'note', icon: MessageSquarePlus, label: 'Add to notes, without a highlight' },
  { tool: 'area', icon: Camera, label: 'Snapshot: drag over a figure or table to keep a picture of it' },
]

export function setColor(c: ColorName) {
  useUi.setState({ color: c })
  void updateSettings({ highlightColor: c })
}

/** The annotation tools and the highlight colour. */
export function ToolButtons({ area = true }: { area?: boolean }) {
  const tool = useUi((s) => s.tool)
  const color = useUi((s) => s.color)
  const labels = useProject((s) => s.manifest?.colorLabels)
  return (
    <div className="flex items-center gap-0.5">
      {TOOLS.filter((t) => area || t.tool !== 'area').map(({ tool: t, icon: Icon, label }) => (
        <button key={t} type="button" className="icon-btn" aria-pressed={tool === t} title={label} onClick={() => useUi.setState({ tool: t })}>
          <Icon size={16} />
        </button>
      ))}
      <button
        type="button"
        className="icon-btn ml-0.5 w-9"
        title="Highlight colour"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          showContextMenu(
            r.left,
            r.bottom + 4,
            COLOR_NAMES.map((c) => ({
              label: labels?.[c] ? `${COLORS[c].label}: ${labels[c]}` : COLORS[c].label,
              checked: color === c,
              icon: <span className="block h-3 w-3 rounded-full" style={{ background: COLORS[c].line }} />,
              onClick: () => setColor(c),
            })),
          )
        }}
      >
        <span className="h-3.5 w-3.5 rounded-full ring-2 ring-white/70 dark:ring-black/40" style={{ background: COLORS[color].line }} />
        <ChevronDown size={12} className="ml-0.5" />
      </button>
    </div>
  )
}

/** Page number box with previous and next. */
export function PageNav({ page, pages, onGo }: { page: number; pages: number; onGo: (page: number) => void }) {
  const [value, setValue] = useState(String(page))
  useEffect(() => setValue(String(page)), [page])
  return (
    <div className="flex items-center gap-0.5">
      <button type="button" className="icon-btn" title="Previous page" disabled={page <= 1} onClick={() => onGo(page - 1)}>
        <ChevronUp size={16} />
      </button>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            onGo(Math.max(1, Math.min(pages, Number(value) || 1)))
            ;(e.target as HTMLInputElement).blur()
          }
        }}
        onBlur={() => setValue(String(page))}
        data-page-input
        className="field h-6 w-10 px-1 text-center text-[12px] tabular-nums"
        aria-label="Page"
      />
      <span className="px-1 text-[12px] whitespace-nowrap text-muted tabular-nums">of {pages}</span>
      <button type="button" className="icon-btn" title="Next page" disabled={page >= pages} onClick={() => onGo(page + 1)}>
        <ChevronDown size={16} />
      </button>
    </div>
  )
}

/** Zoom out, the zoom level (with the fits), zoom in. */
export function ZoomControl({ zoom, onZoom }: { zoom: number; onZoom: (v: 'in' | 'out' | 'page-width' | 'page-fit' | 'actual' | number) => void }) {
  return (
    <div className="flex items-center gap-0.5">
      <button type="button" className="icon-btn" title={`Zoom out (${shortcutLabel('Ctrl+-')})`} onClick={() => onZoom('out')}>
        <Minus size={15} />
      </button>
      <button
        type="button"
        className="h-6 min-w-[52px] rounded-md px-1.5 text-[12px] tabular-nums hover:bg-hover"
        title="Zoom"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          showContextMenu(r.left, r.bottom + 4, [
            { label: 'Fit Width', shortcut: 'Ctrl+2', onClick: () => onZoom('page-width') },
            { label: 'Fit Page', shortcut: 'Ctrl+0', onClick: () => onZoom('page-fit') },
            { label: 'Actual Size', shortcut: 'Ctrl+1', onClick: () => onZoom('actual') },
            { separator: true },
            ...[50, 75, 100, 125, 150, 200, 300, 400].map((p) => ({ label: `${p}%`, checked: Math.round(zoom) === p, onClick: () => onZoom(p / 100) })),
          ])
        }}
      >
        {Math.round(zoom)}%
      </button>
      <button type="button" className="icon-btn" title={`Zoom in (${shortcutLabel('Ctrl+=')})`} onClick={() => onZoom('in')}>
        <Plus size={15} />
      </button>
    </div>
  )
}

/** Find in the document: the words, the count, previous and next. */
export function FindBar({
  status,
  onFind,
  onClose,
  initial,
}: {
  status: { current: number; total: number; state: string } | null
  onFind: (query: string, again: 'next' | 'previous' | null) => void
  onClose: () => void
  initial?: string
}) {
  const [query, setQuery] = useState(initial ?? '')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  useEffect(() => {
    if (initial) setQuery(initial)
  }, [initial])
  return (
    <div className="absolute top-2 right-4 z-20 flex items-center gap-1 rounded-lg border border-line2 bg-panel p-1 pl-2.5 shadow-lg">
      <Search size={14} className="text-muted" />
      <input
        ref={ref}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          onFind(e.target.value, null)
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') onFind(query, e.shiftKey ? 'previous' : 'next')
          else if (e.key === 'Escape') onClose()
        }}
        placeholder="Find in this document"
        className="w-48 bg-transparent py-1 text-[12.5px] outline-none"
        aria-label="Find in this document"
      />
      <span className="min-w-[64px] text-right text-[11.5px] text-muted tabular-nums">
        {query && status ? (status.total ? `${status.current} of ${status.total}` : status.state === 'pending' ? '…' : 'Not found') : ''}
      </span>
      <button type="button" className="icon-btn h-6 w-6" title="Previous (Shift+Enter)" onClick={() => onFind(query, 'previous')}>
        <ChevronLeft size={14} />
      </button>
      <button type="button" className="icon-btn h-6 w-6" title="Next (Enter)" onClick={() => onFind(query, 'next')}>
        <ChevronRight size={14} />
      </button>
      <button type="button" className="icon-btn h-6 w-6" title="Close (Esc)" onClick={onClose}>
        <X size={14} />
      </button>
    </div>
  )
}

/**
 * The toolbar that appears beside selected text: highlight, highlight and add
 * to notes, add to notes, copy, and the colours.
 */
export function SelectionBar({
  x,
  y,
  onAction,
  onCopy,
}: {
  x: number
  y: number
  onAction: (action: 'highlight' | 'highlightNote' | 'note', color?: ColorName) => void
  onCopy: (withCitation: boolean) => void
}) {
  const color = useUi((s) => s.color)
  return (
    <div
      className="absolute z-30 flex items-center gap-0.5 rounded-lg border border-line2 bg-panel p-1 shadow-xl"
      style={{ left: x, top: y }}
      onMouseDown={(e) => e.preventDefault()}
      role="toolbar"
      aria-label="Selected text"
    >
      <button type="button" className="btn btn-ghost btn-sm" title={`Highlight (${shortcutLabel('Ctrl+H')})`} onClick={() => onAction('highlight')}>
        <Highlighter size={14} style={{ color: COLORS[color].line }} /> Highlight
      </button>
      <button type="button" className="btn btn-ghost btn-sm" title={`Highlight and add to notes (${shortcutLabel('Ctrl+Shift+H')})`} onClick={() => onAction('highlightNote')}>
        <SquarePen size={14} className="text-accent" /> Highlight + Note
      </button>
      <button type="button" className="btn btn-ghost btn-sm" title={`Add to notes without a highlight (${shortcutLabel('Ctrl+Shift+A')})`} onClick={() => onAction('note')}>
        <MessageSquarePlus size={14} className="text-accent" /> Add to Notes
      </button>
      <span className="mx-0.5 h-5 w-px bg-line" />
      {COLOR_NAMES.map((c) => (
        <button
          key={c}
          type="button"
          title={`Highlight in ${COLORS[c].label.toLowerCase()}`}
          className="grid h-6 w-5 place-items-center"
          onClick={() => {
            setColor(c)
            onAction('highlight', c)
          }}
        >
          <span className="h-3.5 w-3.5 rounded-full" style={{ background: COLORS[c].line, boxShadow: c === color ? `0 0 0 2px var(--panel), 0 0 0 3.5px ${COLORS[c].line}` : undefined }} />
        </button>
      ))}
      <span className="mx-0.5 h-5 w-px bg-line" />
      <button type="button" className="btn btn-ghost btn-sm" title="Copy the text with its citation" onClick={() => onCopy(true)}>
        Copy
      </button>
    </div>
  )
}
