import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { Camera, Copy, Eye, EyeOff, MapPin, MoreHorizontal, Pencil, Quote, StickyNote, Trash2, X } from 'lucide-react'
import type { ColorName, Entry, Item } from '../../types'
import { COLORS, COLOR_NAMES, colorLabel } from '../../lib/colors'
import { inTextCitation, locationLabel, pdfPageNote, quotedText, sectionOf } from '../../lib/citation'
import { cleanRichHtml, copyRich, debounce, escapeHtml, formatDate, htmlToText } from '../../lib/util'
import { call, openLink } from '../../lib/api'
import { updateEntry } from '../../store/project'
import { deleteEntry } from '../../store/actions'
import { type MenuItem, requestNavigate, showContextMenu, toast, useUi } from '../../store/ui'
import RichEditor from './RichEditor'

interface Props {
  item: Item
  entry: Entry
  active: boolean
  flash: boolean
  /** Start with the cursor in the comment. */
  edit: boolean
  onEdited: () => void
  labels?: Partial<Record<ColorName, string>>
}

const shotUrl = (rel: string) => `frnfile://project/${rel.split('/').map(encodeURIComponent).join('/')}`

function citationHtml(item: Item, entry: Entry) {
  return `<blockquote><p>“${escapeHtml(quotedText(entry))}”</p><p>${escapeHtml(inTextCitation(item, entry))}</p></blockquote>`
}

/**
 * One note: where it is in the source, the passage as quoted, the user's own
 * words, and its tags. Double-click it (or its place) to see the place in the
 * document.
 */
function NoteCard({ item, entry, active, flash, edit, onEdited, labels }: Props) {
  const [editing, setEditing] = useState(edit)
  const [quoteEdit, setQuoteEdit] = useState(false)
  const [tagText, setTagText] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const clickTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const color = COLORS[entry.color]
  const location = locationLabel(entry)
  const section = sectionOf(entry)
  const pdfNote = pdfPageNote(entry)
  const quote = quotedText(entry)

  useEffect(() => {
    if (edit) {
      setEditing(true)
      onEdited()
    }
  }, [edit, onEdited])

  // The comment is written back a moment after typing stops, and at once when the editor closes.
  const save = useMemo(() => debounce((html: string) => updateEntry(item.id, entry.id, { comment: html }), 350), [item.id, entry.id])
  const pending = useRef<string | null>(null)

  const goToPlace = () => {
    if (!entry.anchor) {
      toast('This note is not attached to a place in the document.', { ms: 2200 })
      return
    }
    requestNavigate(item.id, entry.id)
  }

  const copy = (kind: 'quote' | 'cited' | 'citation') => {
    const cite = inTextCitation(item, entry)
    if (kind === 'citation') void copyRich(escapeHtml(cite), cite)
    else if (kind === 'quote') void copyRich(`<p>${escapeHtml(quote)}</p>`, quote)
    else void copyRich(citationHtml(item, entry), `“${quote}” ${cite}`)
    toast('Copied', { ms: 1200 })
  }

  const colorMenu = (): MenuItem[] =>
    COLOR_NAMES.map((c) => ({
      label: colorLabel(c, labels),
      checked: entry.color === c,
      icon: entry.color === c ? undefined : <span className="block h-3 w-3 rounded-full" style={{ background: COLORS[c].line }} />,
      onClick: () => updateEntry(item.id, entry.id, { color: c }),
    }))

  const menu = (): MenuItem[] => [
    { label: 'Show Place in Document', icon: <MapPin size={14} />, shortcut: 'Alt+Left', disabled: !entry.anchor, onClick: goToPlace },
    { separator: true },
    ...(quote
      ? [
          { label: 'Copy Quote with Citation', icon: <Copy size={14} />, onClick: () => copy('cited') },
          { label: 'Copy Quote', icon: <Quote size={14} />, onClick: () => copy('quote') },
        ]
      : []),
    { label: 'Copy Citation', icon: <Copy size={14} />, onClick: () => copy('citation') },
    { separator: true },
    ...(quote ? [{ label: 'Edit Quoted Text', icon: <Pencil size={14} />, onClick: () => setQuoteEdit(true) }] : []),
    { label: 'Edit My Notes', icon: <StickyNote size={14} />, onClick: () => setEditing(true) },
    { label: 'Colour', items: colorMenu() },
    ...(entry.kind === 'text'
      ? [
          entry.highlight
            ? { label: 'Hide Highlight on the Page', icon: <EyeOff size={14} />, onClick: () => updateEntry(item.id, entry.id, { highlight: false }) }
            : { label: 'Highlight on the Page', icon: <Eye size={14} />, onClick: () => updateEntry(item.id, entry.id, { highlight: true }) },
        ]
      : []),
    ...(entry.highlight && entry.listed && entry.kind !== 'note'
      ? [{ label: 'Remove from Notes, Keep Highlight', onClick: () => updateEntry(item.id, entry.id, { listed: false }) }]
      : []),
    ...(entry.screenshot
      ? [{ label: 'Open Picture of the Place', icon: <Camera size={14} />, onClick: () => void call('project:openExternally', entry.screenshot).catch(() => toast('The picture could not be opened.', { tone: 'error' })) }]
      : []),
    { separator: true },
    { label: 'Delete Note', icon: <Trash2 size={14} />, danger: true, onClick: () => deleteEntry(item.id, entry.id) },
  ]

  const commentHtml = useMemo(() => cleanRichHtml(entry.comment), [entry.comment])
  const longQuote = quote.length > 420

  const addTag = (raw: string) => {
    const tag = raw.replace(/^#/, '').trim()
    setTagText(null)
    if (!tag || entry.tags.includes(tag)) return
    updateEntry(item.id, entry.id, { tags: [...entry.tags, tag] })
  }

  const dragStart = (e: DragEvent) => {
    // Drop a note on a note page to quote it there, with its citation.
    const text = quote ? `“${quote}” ${inTextCitation(item, entry)}` : htmlToText(entry.comment)
    e.dataTransfer.setData('text/html', quote ? citationHtml(item, entry) : commentHtml)
    e.dataTransfer.setData('text/plain', text)
    e.dataTransfer.effectAllowed = 'copy'
  }

  return (
    <div
      data-entry={entry.id}
      className={`note-card ${active ? 'active' : ''} ${flash ? 'flash' : ''} ${entry.listed ? '' : 'opacity-80'}`}
      style={{ '--card-line': color.line, '--card-soft': color.soft } as CSSProperties}
      onClick={() => useUi.setState({ activeEntryId: entry.id })}
      onMouseDown={(e) => {
        // A double-click goes to the note's place; it must not also select a word of the quote.
        if (e.detail > 1 && !(e.target as Element).closest('.ProseMirror, input, textarea')) e.preventDefault()
      }}
      onDoubleClick={(e) => {
        if ((e.target as Element).closest('.ProseMirror, input, textarea, button')) return
        clearTimeout(clickTimer.current)
        goToPlace()
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        useUi.setState({ activeEntryId: entry.id })
        showContextMenu(e.clientX, e.clientY, menu())
      }}
      draggable={!editing && !quoteEdit && tagText === null}
      onDragStart={dragStart}
    >
      <div className="flex min-h-[22px] items-center gap-1.5">
        {location ? (
          <button type="button" className="loc-chip" title={`Show this place in the document${pdfNote ? ` (${pdfNote})` : ''}. Double-clicking the note does the same.`} onClick={goToPlace}>
            <MapPin size={11} />
            {location}
          </button>
        ) : (
          <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">{entry.kind === 'note' ? 'My note' : entry.kind === 'area' ? 'Snapshot' : 'Passage'}</span>
        )}
        {section && (
          <span className="min-w-0 truncate text-[11.5px] text-muted" title={`Section: ${section}`}>
            {section}
          </span>
        )}
        <span className="flex-1" />
        {!entry.listed && <span className="text-[10.5px] text-faint">Highlight only</span>}
        <button
          type="button"
          className="grid h-6 w-6 place-items-center rounded-md hover:bg-hover"
          title={`Colour: ${colorLabel(entry.color, labels)}`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            showContextMenu(r.left, r.bottom + 4, colorMenu())
          }}
        >
          <span className="h-3 w-3 rounded-full" style={{ background: color.line }} />
        </button>
        <button
          type="button"
          className="icon-btn h-6 w-6"
          title="More"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            showContextMenu(r.right - 220, r.bottom + 4, menu())
          }}
        >
          <MoreHorizontal size={15} />
        </button>
      </div>

      {entry.kind === 'area' && entry.screenshot && (
        <img
          src={shotUrl(entry.screenshot)}
          alt="Snapshot of an area of the page"
          className="mt-1.5 max-h-64 w-full rounded-md border border-line bg-white object-contain"
          draggable={false}
        />
      )}

      {quote &&
        (quoteEdit ? (
          <textarea
            className="field mt-1.5 font-serif text-[13.5px]"
            defaultValue={quote}
            rows={Math.min(10, Math.max(3, Math.ceil(quote.length / 60)))}
            autoFocus
            onBlur={(e) => {
              setQuoteEdit(false)
              const q = e.target.value.trim()
              if (q && q !== entry.quote) updateEntry(item.id, entry.id, { quote: q })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuoteEdit(false)
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) (e.target as HTMLTextAreaElement).blur()
            }}
          />
        ) : (
          <blockquote className={`quote selectable ${longQuote && !expanded ? 'line-clamp-6' : ''}`}>“{quote}”</blockquote>
        ))}
      {longQuote && !quoteEdit && (
        <button type="button" className="mb-1 text-[11.5px] text-accent hover:underline" onClick={() => setExpanded((x) => !x)}>
          {expanded ? 'Show less' : 'Show all'}
        </button>
      )}

      <div className="text-[13px] leading-relaxed">
        {editing ? (
          <RichEditor
            value={entry.comment}
            placeholder={quote ? 'Your notes on this passage…' : 'Write your note…'}
            autoFocus
            onChange={(html) => {
              pending.current = html
              save(html)
            }}
            onBlur={() => {
              save.cancel()
              if (pending.current !== null) {
                updateEntry(item.id, entry.id, { comment: pending.current })
                pending.current = null
              }
              setEditing(false)
            }}
          />
        ) : entry.comment ? (
          <div
            className="rich-view selectable cursor-text"
            onClick={(e) => {
              const link = (e.target as Element).closest('a')
              if (link) {
                e.preventDefault()
                openLink(link.href)
                return
              }
              clearTimeout(clickTimer.current)
              clickTimer.current = setTimeout(() => setEditing(true), 260)
            }}
            dangerouslySetInnerHTML={{ __html: commentHtml }}
          />
        ) : (
          <button type="button" className="w-full py-0.5 text-left text-[12.5px] text-faint hover:text-muted" onClick={() => setEditing(true)}>
            {quote || entry.kind === 'area' ? 'Add your notes…' : 'Write your note…'}
          </button>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {entry.tags.map((t) => (
          <span key={t} className="tag-chip">
            #{t}
            <button type="button" className="text-faint hover:text-danger" aria-label={`Remove the tag ${t}`} onClick={() => updateEntry(item.id, entry.id, { tags: entry.tags.filter((x) => x !== t) })}>
              <X size={10} />
            </button>
          </span>
        ))}
        {tagText !== null ? (
          <input
            autoFocus
            list="frn-tags"
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
            onBlur={() => addTag(tagText)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                addTag(tagText)
              } else if (e.key === 'Escape') setTagText(null)
            }}
            placeholder="tag"
            className="field h-[20px] w-24 px-1.5 text-[11.5px]"
          />
        ) : (
          <button type="button" className="rounded px-1 text-[11.5px] text-faint hover:text-accent" onClick={() => setTagText('')}>
            + Tag
          </button>
        )}
        <span className="flex-1" />
        <span className="text-[10.5px] text-faint" title={`Added ${formatDate(entry.created, true)}`}>
          {formatDate(entry.created)}
        </span>
      </div>
    </div>
  )
}

export default memo(NoteCard)
