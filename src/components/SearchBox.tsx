import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { FileSearch, Search, X } from 'lucide-react'
import { useProject } from '../store/project'
import { requestFind, requestFocus, requestNavigate, useUi } from '../store/ui'
import { selectItem } from '../store/actions'
import { type Results, type Snippet, search, terms } from '../lib/search'
import { authorYear, displayTitle, locationLabel } from '../lib/citation'
import { COLORS } from '../lib/colors'
import { shortcutLabel } from '../lib/api'
import ItemIcon from './ui/ItemIcon'

function Snip({ s }: { s: Snippet }) {
  return (
    <span className="text-fg2">
      {s.before}
      {s.match && <mark className="rounded-sm bg-amber-200 px-0.5 text-fg dark:bg-amber-500/40">{s.match}</mark>}
      {s.after}
    </span>
  )
}

type Row = { key: string; run: () => void }

/**
 * One search for everything in the project: sources by their details, every
 * note, and the full text of every document. In the title bar, Ctrl+Shift+F.
 */
export default function SearchBox() {
  const open = useUi((s) => s.searchOpen)
  const openItemId = useUi((s) => s.openItemId)
  const indexing = useUi((s) => s.indexing)
  const manifest = useProject((s) => s.manifest)
  const notes = useProject((s) => s.notes)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [scope, setScope] = useState<'all' | 'doc'>('all')
  const [hot, setHot] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 160)
    return () => clearTimeout(t)
  }, [query])

  useEffect(() => {
    if (open) {
      input.current?.focus()
      input.current?.select()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const down = (e: globalThis.MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) useUi.setState({ searchOpen: false })
    }
    window.addEventListener('mousedown', down, true)
    return () => window.removeEventListener('mousedown', down, true)
  }, [open])

  const docScope = scope === 'doc' && openItemId ? openItemId : null
  const results: Results | null = useMemo(
    () => (debounced.trim() && manifest ? search(debounced, docScope) : null),
    // Notes and the indexing progress change what can be found.
    [debounced, docScope, manifest, notes, indexing?.done],
  )

  const close = () => {
    useUi.setState({ searchOpen: false })
    input.current?.blur()
  }

  const rows: Row[] = []
  if (results) {
    for (const item of results.items) rows.push({ key: `i${item.id}`, run: () => (selectItem(item.id), close()) })
    for (const hit of results.notes) {
      rows.push({
        key: `n${hit.entry.id}`,
        run: () => {
          if (hit.entry.id.startsWith('page:')) selectItem(hit.item.id)
          else {
            selectItem(hit.item.id)
            if (hit.entry.anchor) requestNavigate(hit.item.id, hit.entry.id)
            requestFocus(hit.entry)
          }
          close()
        },
      })
    }
    const words = terms(debounced)
    const phrase = debounced.match(/"([^"]+)"/)?.[1] ?? words[0] ?? ''
    for (const doc of results.docs) {
      for (const h of doc.hits) rows.push({ key: `d${doc.item.id}-${h.page}`, run: () => (requestFind(doc.item.id, h.page, phrase), close()) })
    }
  }
  const hotKey = rows[Math.min(hot, rows.length - 1)]?.key
  let index = -1
  const rowProps = (key: string) => {
    index++
    const i = index
    return {
      'data-hot': key === hotKey || undefined,
      onMouseEnter: () => setHot(i),
      onMouseDown: (e: MouseEvent) => e.preventDefault(),
      onClick: () => rows[i]?.run(),
      className: `flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left ${key === hotKey ? 'bg-sel' : 'hover:bg-hover'}`,
    }
  }

  return (
    <div ref={box} className="no-drag relative w-[min(460px,34vw)]">
      <div className={`flex h-[26px] items-center gap-2 rounded-md px-2.5 transition-colors ${open ? 'bg-white text-slate-900' : 'bg-white/14 text-white/85 hover:bg-white/22'}`}>
        <Search size={14} className="flex-none opacity-80" />
        <input
          ref={input}
          value={query}
          disabled={!manifest}
          onChange={(e) => {
            setQuery(e.target.value)
            setHot(0)
            if (!open) useUi.setState({ searchOpen: true })
          }}
          onFocus={() => useUi.setState({ searchOpen: true })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (query) setQuery('')
              else close()
            } else if (e.key === 'ArrowDown') setHot((h) => Math.min(h + 1, rows.length - 1))
            else if (e.key === 'ArrowUp') setHot((h) => Math.max(h - 1, 0))
            else if (e.key === 'Enter') rows[Math.min(hot, rows.length - 1)]?.run()
            else return
            e.preventDefault()
          }}
          // The project's name is shown here, as the title bar has no room of its own for it.
          placeholder={manifest ? (open ? 'Search notes, quotes and the text of documents' : `Search ${manifest.name}`) : 'Open a project to search it'}
          className={`min-w-0 flex-1 bg-transparent text-[12.5px] outline-none ${open ? 'placeholder:text-slate-400' : 'placeholder:text-white/70'}`}
          aria-label="Search notes and documents"
        />
        {query ? (
          <button type="button" className="opacity-60 hover:opacity-100" aria-label="Clear" onMouseDown={(e) => e.preventDefault()} onClick={() => setQuery('')}>
            <X size={13} />
          </button>
        ) : (
          <span className={`kbd ${open ? '' : 'text-white/60'}`}>{shortcutLabel('Ctrl+Shift+F')}</span>
        )}
      </div>

      {open && manifest && (
        <div className="menu thin-scroll absolute top-[31px] left-1/2 z-[125] max-h-[70vh] w-[min(640px,92vw)] -translate-x-1/2 overflow-auto p-2 text-fg">
          <div className="mb-1 flex items-center gap-2 px-1">
            <div className="seg">
              <button type="button" aria-pressed={scope === 'all'} onMouseDown={(e) => e.preventDefault()} onClick={() => setScope('all')}>
                Whole project
              </button>
              <button type="button" aria-pressed={scope === 'doc'} disabled={!openItemId} onMouseDown={(e) => e.preventDefault()} onClick={() => setScope('doc')}>
                This document
              </button>
            </div>
            <span className="flex-1" />
            {indexing && (
              <span className="text-[11.5px] text-muted">
                Reading documents for search: {indexing.done} of {indexing.total}
              </span>
            )}
          </div>

          {!debounced.trim() && (
            <p className="px-2 py-3 text-[12.5px] text-muted">
              Type to search the notes, the details of every source, and the full text of every document. Put words in quotes to find them together, as in “sample size”.
            </p>
          )}

          {results && !rows.length && <p className="px-2 py-3 text-[12.5px] text-muted">Nothing matches “{debounced}”.</p>}

          {results && results.items.length > 0 && (
            <Section title="Sources">
              {results.items.map((item) => (
                <button key={item.id} type="button" {...rowProps(`i${item.id}`)}>
                  <ItemIcon item={item} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{displayTitle(item)}</span>
                    <span className="block truncate text-[11.5px] text-muted">{authorYear(item)}</span>
                  </span>
                </button>
              ))}
            </Section>
          )}

          {results && results.notes.length > 0 && (
            <Section title={`Notes (${results.notes.length})`}>
              {results.notes.map((hit) => (
                <button key={hit.entry.id} type="button" {...rowProps(`n${hit.entry.id}`)}>
                  <span className="mt-1 h-3.5 w-1 flex-none rounded" style={{ background: COLORS[hit.entry.color].line }} />
                  <span className="min-w-0 flex-1 text-[12.5px]">
                    <span className="line-clamp-2">
                      <Snip s={hit.snippet} />
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-muted">
                      {displayTitle(hit.item)}
                      {locationLabel(hit.entry) && ` · ${locationLabel(hit.entry)}`}
                    </span>
                  </span>
                </button>
              ))}
            </Section>
          )}

          {results && results.docs.length > 0 && (
            <Section title="In the documents">
              {results.docs.map((doc) => (
                <div key={doc.item.id} className="mb-1">
                  <div className="flex items-center gap-2 px-2.5 pt-1 pb-0.5 text-[12px] font-medium">
                    <ItemIcon item={doc.item} size={14} />
                    <span className="truncate">{displayTitle(doc.item)}</span>
                    <span className="flex-none text-[11px] font-normal text-muted">
                      {doc.total} page{doc.total === 1 ? '' : 's'}
                    </span>
                  </div>
                  {doc.hits.map((h) => (
                    <button key={h.page} type="button" {...rowProps(`d${doc.item.id}-${h.page}`)}>
                      <FileSearch size={13} className="mt-0.5 flex-none text-muted" />
                      <span className="w-12 flex-none text-[11.5px] font-semibold text-accent">{doc.item.type === 'html' ? 'Page' : `p. ${h.label ?? h.page}`}</span>
                      <span className="line-clamp-2 min-w-0 flex-1 text-[12.5px]">
                        <Snip s={h.snippet} />
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </Section>
          )}
        </div>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-1.5">
      <div className="px-2.5 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-muted uppercase">{title}</div>
      {children}
    </div>
  )
}
