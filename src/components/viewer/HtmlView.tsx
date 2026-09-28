import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Highlighter, Loader2, MessageSquarePlus, SquarePen, StickyNote, Trash2 } from 'lucide-react'
import type { ColorName, Entry, Item } from '../../types'
import { call, openLink } from '../../lib/api'
import { COLORS, COLOR_NAMES } from '../../lib/colors'
import { anchorFromRange, decodeHtml, rangeForAnchor, sanitizeHtml, unwrapMarks, wrapRange } from '../../lib/html'
import { cleanQuote, copyRich, errorMessage, escapeHtml } from '../../lib/util'
import { inTextCitation } from '../../lib/citation'
import { type SelectionAction, type ViewerApi, viewerBus } from '../../lib/viewerBus'
import { addEntry, updateEntry, useProject } from '../../store/project'
import { deleteEntry, makeEntry, saveScreenshot } from '../../store/actions'
import { type MenuItem, requestFocus, showContextMenu, toast, ui, useUi } from '../../store/ui'
import { handleShortcut } from '../../commands'
import { FindBar, SelectionBar, ToolButtons, ZoomControl, setColor } from './ViewerTools'

const FRAME_CSS = `
mark.frn-hl { background: var(--hl); color: inherit; border-radius: 2px; padding: 0; mix-blend-mode: multiply; cursor: pointer; }
mark.frn-hl.note-only { background: transparent; mix-blend-mode: normal; border-bottom: 2px dashed var(--hl-line); }
mark.frn-hl.active { box-shadow: 0 0 0 1.5px var(--hl-line); }
mark.frn-hl.flash { animation: frn-flash 1.6s ease-out; }
@keyframes frn-flash { 0%, 30% { box-shadow: 0 0 0 3px var(--hl-line), 0 0 14px 4px var(--hl-line); } 100% { box-shadow: none; } }
::selection { background: rgba(13, 148, 136, 0.3); }
`

const IDLE_VIEWER = { kind: null, page: 0, pages: 0, zoom: 100, canZoom: false, canAnnotate: false, hasSelection: false }

/** A saved web page: shown without its scripts, and highlighted and quoted like a paper. */
export default function HtmlView({ item }: { item: Item }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [zoom, setZoom] = useState(100)
  const [bar, setBar] = useState<{ x: number; y: number } | null>(null)
  const [findStatus, setFindStatus] = useState<{ current: number; total: number; state: string } | null>(null)
  const entries = useProject((s) => s.notes[item.id]?.entries)
  const activeEntryId = useUi((s) => s.activeEntryId)
  const navRequest = useUi((s) => s.navRequest)
  const findOpen = useUi((s) => s.findOpen)
  const tool = useUi((s) => s.tool)
  const flashing = useRef<string | null>(null)

  const doc = () => frame.current?.contentDocument ?? null

  useEffect(() => {
    let cancelled = false
    setReady(false)
    call<Uint8Array>('project:readFile', item.file)
      .then((bytes) => {
        if (cancelled) return
        const dir = item.file!.slice(0, item.file!.lastIndexOf('/') + 1)
        const base = `frnfile://project/${dir.split('/').map(encodeURIComponent).join('/')}`
        setHtml(sanitizeHtml(decodeHtml(bytes), base, FRAME_CSS))
      })
      .catch((err) => !cancelled && setError(errorMessage(err)))
    return () => {
      cancelled = true
    }
  }, [item.id, item.sha1, item.file])

  // -- the highlights --------------------------------------------------------------------------------

  const paint = useCallback(() => {
    const d = doc()
    if (!d?.body) return
    unwrapMarks(d, 'mark.frn-hl')
    for (const e of entries ?? []) {
      const a = e.anchor
      if (a?.type !== 'html' || (!e.highlight && !e.listed)) continue
      const range = rangeForAnchor(d, a)
      if (!range) continue
      wrapRange(range, () => {
        const m = d.createElement('mark')
        m.className = `frn-hl${e.highlight ? '' : ' note-only'}${e.id === activeEntryId ? ' active' : ''}${e.id === flashing.current ? ' flash' : ''}`
        m.dataset.entry = e.id
        m.style.setProperty('--hl', COLORS[e.color].mark)
        m.style.setProperty('--hl-line', COLORS[e.color].line)
        return m
      })
    }
  }, [entries, activeEntryId])

  useEffect(() => {
    if (ready) paint()
  }, [ready, paint])

  const marksOf = (id: string) => Array.from(doc()?.querySelectorAll<HTMLElement>(`mark.frn-hl[data-entry="${id}"]`) ?? [])

  const goToEntry = useCallback(
    (entry: Entry) => {
      const d = doc()
      if (!d || entry.anchor?.type !== 'html') return
      flashing.current = entry.id
      paint()
      setTimeout(() => {
        flashing.current = null
      }, 1700)
      const first = marksOf(entry.id)[0]
      if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' })
      else {
        const range = rangeForAnchor(d, entry.anchor)
        range?.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }
    },
    [paint],
  )

  // -- notes from the selection -----------------------------------------------------------------------

  const capture = async (entry: Entry) => {
    // A picture of the passage in its paragraph, as it looks on screen.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const f = frame.current
    const marks = marksOf(entry.id)
    if (!f || !marks.length) return
    const block = marks[0].closest('p, li, blockquote, td, dd, figure, div') as HTMLElement | null
    const rects = marks.map((m) => m.getBoundingClientRect())
    const area = block ? block.getBoundingClientRect() : rects[0]
    const top = Math.min(area.top, ...rects.map((r) => r.top)) - 8
    const bottom = Math.max(area.bottom, ...rects.map((r) => r.bottom)) + 8
    const left = Math.min(area.left, ...rects.map((r) => r.left)) - 8
    const right = Math.max(area.right, ...rects.map((r) => r.right)) + 8
    const fr = f.getBoundingClientRect()
    const x = Math.max(fr.left, fr.left + left)
    const y = Math.max(fr.top, fr.top + top)
    const width = Math.min(fr.right, fr.left + right) - x
    const height = Math.min(fr.bottom, fr.top + bottom) - y
    if (width < 10 || height < 10) return
    try {
      const png = await call<Uint8Array>('window:capture', { x, y, width, height })
      updateEntry(item.id, entry.id, { screenshot: await saveScreenshot(item, entry, png) })
    } catch {
      /* the note stands without its picture */
    }
  }

  const fromSelection = useCallback(
    async (action: SelectionAction, color?: ColorName): Promise<boolean> => {
      const d = doc()
      const sel = d?.getSelection()
      if (!d || !sel || sel.isCollapsed || !sel.rangeCount) return false
      const anchor = anchorFromRange(d, sel.getRangeAt(0))
      if (!anchor) return false
      const entry = makeEntry({
        kind: 'text',
        quote: cleanQuote(anchor.exact, false),
        color: color ?? ui().color,
        highlight: action !== 'note',
        listed: action !== 'highlight',
        anchor,
      })
      sel.removeAllRanges()
      setBar(null)
      addEntry(item.id, entry)
      if (entry.listed) requestFocus(entry, ui().settings?.focusCommentOnAdd !== false)
      void capture(entry)
      return true
    },
    [item],
  )

  // The page's listeners are attached once, when it loads; they call the latest of these.
  const latest = useRef({ fromSelection, goToEntry })
  latest.current = { fromSelection, goToEntry }

  const copySelection = (withCitation: boolean) => {
    const sel = doc()?.getSelection()
    const text = sel ? cleanQuote(sel.toString(), false) : ''
    if (!text) return
    const cite = withCitation ? ` ${inTextCitation(item)}` : ''
    void copyRich(`<p>“${escapeHtml(text)}”${escapeHtml(cite)}</p>`, `“${text}”${cite}`).then(() => toast('Copied', { ms: 1200 }))
    setBar(null)
  }

  // -- the page's own events ----------------------------------------------------------------------------

  const onLoad = () => {
    const d = doc()
    const f = frame.current
    if (!d || !f) return
    d.documentElement.style.zoom = String(zoom / 100)
    const toPanel = (x: number, y: number) => {
      const fr = f.getBoundingClientRect()
      const br = body.current!.getBoundingClientRect()
      return { x: fr.left - br.left + x, y: fr.top - br.top + y }
    }
    d.addEventListener('mouseup', (e) => {
      setTimeout(() => {
        const sel = d.getSelection()
        const has = !!sel && !sel.isCollapsed && !!sel.toString().trim()
        useUi.setState((s) => ({ viewer: { ...s.viewer, hasSelection: has } }))
        if (has) {
          const t = ui().tool
          if (t === 'highlight' || t === 'highlightNote' || t === 'note') void latest.current.fromSelection(t)
          else {
            const rects = Array.from(sel!.getRangeAt(0).getClientRects()).filter((r) => r.width > 0)
            const last = rects[rects.length - 1]
            if (last) {
              const p = toPanel(last.right, last.bottom)
              const width = body.current!.clientWidth
              setBar({ x: Math.max(8, Math.min(width - 528, p.x - 260)), y: p.y + 8 })
            }
          }
          return
        }
        setBar(null)
        const mark = (e.target as Element).closest?.('mark.frn-hl') as HTMLElement | null
        const found = mark ? useProject.getState().notes[item.id]?.entries.find((x) => x.id === mark.dataset.entry) : null
        if (found?.listed) requestFocus(found)
      }, 0)
    })
    d.addEventListener('dblclick', (e) => {
      const all = useProject.getState().notes[item.id]?.entries ?? []
      const mark = (e.target as Element).closest?.('mark.frn-hl') as HTMLElement | null
      let entry = mark ? all.find((x) => x.id === mark.dataset.entry && x.listed) : undefined
      if (!entry) {
        // The note nearest the place double-clicked.
        let best: { e: Entry; d: number } | null = null
        for (const m of Array.from(d.querySelectorAll<HTMLElement>('mark.frn-hl'))) {
          const r = m.getBoundingClientRect()
          const dist = Math.abs(r.top + r.height / 2 - e.clientY)
          const candidate = all.find((x) => x.id === m.dataset.entry && x.listed)
          if (candidate && dist < 140 && (!best || dist < best.d)) best = { e: candidate, d: dist }
        }
        entry = best?.e
      }
      if (entry) {
        d.getSelection()?.removeAllRanges()
        requestFocus(entry)
        latest.current.goToEntry(entry)
      } else toast('There are no notes near this place on the page.', { ms: 2200 })
    })
    d.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      const p = toPanel(e.clientX, e.clientY)
      const br = body.current!.getBoundingClientRect()
      const sel = d.getSelection()
      const mark = (e.target as Element).closest?.('mark.frn-hl') as HTMLElement | null
      const hit = mark ? useProject.getState().notes[item.id]?.entries.find((x) => x.id === mark.dataset.entry) : null
      let menu: MenuItem[]
      if (sel && !sel.isCollapsed && sel.toString().trim()) {
        menu = [
          { label: 'Highlight', icon: <Highlighter size={14} />, shortcut: 'Ctrl+H', onClick: () => void latest.current.fromSelection('highlight') },
          { label: 'Highlight and Add to Notes', icon: <SquarePen size={14} />, shortcut: 'Ctrl+Shift+H', onClick: () => void latest.current.fromSelection('highlightNote') },
          { label: 'Add to Notes', icon: <MessageSquarePlus size={14} />, shortcut: 'Ctrl+Shift+A', onClick: () => void latest.current.fromSelection('note') },
          {
            label: 'Highlight in Colour',
            items: COLOR_NAMES.map((cn) => ({ label: COLORS[cn].label, icon: <span className="block h-3 w-3 rounded-full" style={{ background: COLORS[cn].line }} />, onClick: () => (setColor(cn), void latest.current.fromSelection('highlight', cn)) })),
          },
          { separator: true },
          { label: 'Copy', icon: <Copy size={14} />, onClick: () => copySelection(false) },
          { label: 'Copy with Citation', icon: <Copy size={14} />, onClick: () => copySelection(true) },
        ]
      } else if (hit) {
        menu = [
          hit.listed
            ? { label: 'Show in Notes', icon: <StickyNote size={14} />, onClick: () => requestFocus(hit) }
            : { label: 'Add to Notes', icon: <MessageSquarePlus size={14} />, onClick: () => (updateEntry(item.id, hit.id, { listed: true }), requestFocus(hit.id, true)) },
          { label: 'Colour', items: COLOR_NAMES.map((cn) => ({ label: COLORS[cn].label, checked: hit.color === cn, onClick: () => updateEntry(item.id, hit.id, { color: cn }) })) },
          { separator: true },
          { label: hit.listed ? 'Delete Note' : 'Remove Highlight', icon: <Trash2 size={14} />, danger: true, onClick: () => deleteEntry(item.id, hit.id) },
        ]
      } else {
        menu = [{ label: 'Select text to highlight it or add it to your notes.', disabled: true }]
      }
      showContextMenu(br.left + p.x, br.top + p.y, menu)
    })
    d.addEventListener('click', (e) => {
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
      if (!a) return
      const href = a.getAttribute('href') ?? ''
      e.preventDefault()
      if (href.startsWith('#')) d.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: 'smooth' })
      else if (/^(https?|mailto):/i.test(a.href)) openLink(a.href)
    })
    d.addEventListener('keydown', (e) => {
      if (!handleShortcut(e) && e.key === 'Escape') {
        setBar(null)
        if (ui().tool !== 'select') useUi.setState({ tool: 'select' })
      }
    })
    d.addEventListener('scroll', () => setBar(null), { passive: true })
    d.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return
        e.preventDefault()
        setZoom((z) => Math.max(40, Math.min(300, z + (e.deltaY < 0 ? 10 : -10))))
      },
      { passive: false },
    )
    setReady(true)
  }

  useEffect(() => {
    const d = doc()
    if (d?.documentElement) d.documentElement.style.zoom = String(zoom / 100)
    useUi.setState((s) => ({ viewer: { ...s.viewer, zoom } }))
  }, [zoom])

  useEffect(() => {
    if (!ready || !navRequest || navRequest.itemId !== item.id) return
    const entry = entries?.find((e) => e.id === navRequest.entryId)
    if (entry) goToEntry(entry)
    useUi.setState({ navRequest: null })
  }, [navRequest, ready, entries, item.id, goToEntry])

  const find = (query: string, again: 'next' | 'previous' | null) => {
    const w = frame.current?.contentWindow as (Window & { find?: (s: string, cs: boolean, back: boolean, wrap: boolean) => boolean }) | null
    if (!w?.find || !query) return setFindStatus(null)
    const text = (doc()?.body.textContent ?? '').toLowerCase()
    const total = text.split(query.toLowerCase()).length - 1
    if (!again) doc()?.getSelection()?.removeAllRanges()
    const found = w.find(query, false, again === 'previous', true)
    setFindStatus({ current: found ? 1 : 0, total, state: found ? 'found' : 'notfound' })
  }

  // The viewer, for the menus, the ribbon and the arrows.
  useEffect(() => {
    const api: ViewerApi = {
      itemId: item.id,
      goToEntry,
      entryHere: () => {
        const d = doc()
        const all = useProject.getState().notes[item.id]?.entries ?? []
        const sel = d?.getSelection()
        const node = sel && !sel.isCollapsed ? sel.anchorNode?.parentElement?.closest('mark.frn-hl') : null
        const byMark = node ? all.find((e) => e.id === (node as HTMLElement).dataset.entry) : undefined
        if (byMark) return byMark
        const h = frame.current?.clientHeight ?? 0
        for (const m of Array.from(d?.querySelectorAll<HTMLElement>('mark.frn-hl') ?? [])) {
          const r = m.getBoundingClientRect()
          if (r.bottom > 0 && r.top < h) {
            const e = all.find((x) => x.id === m.dataset.entry && x.listed)
            if (e) return e
          }
        }
        return null
      },
      applySelection: (action) => fromSelection(action),
      hasSelection: () => !!doc()?.getSelection()?.toString().trim(),
      zoomIn: () => setZoom((z) => Math.min(300, z + 10)),
      zoomOut: () => setZoom((z) => Math.max(40, z - 10)),
      setZoom: (z) => setZoom(typeof z === 'number' ? Math.round(z * 100) : 100),
      find: (q, again) => find(q, again ?? null),
    }
    viewerBus.set(api)
    useUi.setState((s) => ({ viewer: { ...s.viewer, kind: 'html', canZoom: true, canAnnotate: true, page: 0, pages: 0 } }))
    return () => {
      viewerBus.clear(api)
      useUi.setState({ viewer: IDLE_VIEWER })
    }
  }, [item.id, goToEntry, fromSelection])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 flex-none items-center gap-1 border-b border-line bg-panel px-2">
        <ToolButtons area={false} />
        <span className="flex-1" />
        {item.meta?.url && (
          <button type="button" className="btn btn-ghost btn-sm text-accent" onClick={() => openLink(item.meta!.url!)} title={item.meta.url}>
            Open the live page
          </button>
        )}
        <ZoomControl zoom={zoom} onZoom={(v) => setZoom((z) => (v === 'in' ? Math.min(300, z + 10) : v === 'out' ? Math.max(40, z - 10) : typeof v === 'number' ? Math.round(v * 100) : 100))} />
      </div>
      <div ref={body} className="relative min-h-0 flex-1 bg-white">
        {html !== null && (
          <iframe
            ref={frame}
            title={item.name}
            sandbox="allow-same-origin"
            srcDoc={html}
            onLoad={onLoad}
            className="h-full w-full border-0"
            style={{ cursor: tool === 'select' ? undefined : 'text' }}
          />
        )}
        {!ready && !error && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <Loader2 size={24} className="animate-spin text-muted" />
          </div>
        )}
        {error && <p className="p-6 text-danger">This page could not be opened: {error}</p>}
        {findOpen && (
          <FindBar
            status={findStatus}
            onFind={find}
            onClose={() => {
              setFindStatus(null)
              useUi.setState({ findOpen: false })
            }}
          />
        )}
        {bar && tool === 'select' && <SelectionBar x={bar.x} y={bar.y} onAction={(a, c) => void fromSelection(a, c)} onCopy={copySelection} />}
      </div>
    </div>
  )
}
