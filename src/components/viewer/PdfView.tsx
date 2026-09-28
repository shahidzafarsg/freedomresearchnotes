import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Camera, Copy, Highlighter, Loader2, MessageSquarePlus, SquarePen, StickyNote, Trash2, TriangleAlert, ZoomIn, ZoomOut } from 'lucide-react'
import type { ColorName, Entry, Item, NRect } from '../../types'
import { call, shortcutLabel } from '../../lib/api'
import { COLORS, COLOR_NAMES } from '../../lib/colors'
import { passageCrop, printedPage, locatePassage, renderRegion, textInArea } from '../../lib/pdf'
import { cleanQuote, copyRich, errorMessage, escapeHtml } from '../../lib/util'
import { inTextCitation } from '../../lib/citation'
import { type SelectionAction, type ViewerApi, viewerBus } from '../../lib/viewerBus'
import { addEntry, itemById, updateEntry, useProject } from '../../store/project'
import { deleteEntry, makeEntry, saveScreenshot } from '../../store/actions'
import { type MenuItem, requestFocus, showContextMenu, toast, ui, useUi } from '../../store/ui'
import { type FindStatus, PdfController, type PagePoint, type ViewState } from './pdfController'
import { FindBar, PageNav, SelectionBar, ToolButtons, ZoomControl, setColor } from './ViewerTools'

const viewKey = (id: string) => `frn.view.${id}`

function savedView(id: string): ViewState | null {
  try {
    return JSON.parse(localStorage.getItem(viewKey(id)) ?? 'null')
  } catch {
    return null
  }
}

function saveView(id: string, view: ViewState) {
  try {
    localStorage.setItem(viewKey(id), JSON.stringify(view))
  } catch {
    /* no storage */
  }
}

const IDLE_VIEWER = { kind: null, page: 0, pages: 0, zoom: 100, canZoom: false, canAnnotate: false, hasSelection: false }

/**
 * A PDF: read it, select text, and highlight it or add it to the notes with
 * its exact place. Double-click a place to see its notes.
 */
export default function PdfView({ item }: { item: Item }) {
  const scroll = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const ctl = useRef<PdfController | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(0)
  const [zoom, setZoom] = useState(100)
  const [bar, setBar] = useState<{ x: number; y: number } | null>(null)
  const [findStatus, setFindStatus] = useState<FindStatus | null>(null)
  const [findInitial, setFindInitial] = useState<string | undefined>(undefined)
  const tool = useUi((s) => s.tool)
  const findOpen = useUi((s) => s.findOpen)
  const activeEntryId = useUi((s) => s.activeEntryId)
  const navRequest = useUi((s) => s.navRequest)
  const findRequest = useUi((s) => s.findRequest)
  const darkPages = useUi((s) => s.dark && !!s.settings?.darkPages)
  const entries = useProject((s) => s.notes[item.id]?.entries)
  const rubber = useRef<{ page: number; el: HTMLDivElement; x0: number; y0: number; div: HTMLElement } | null>(null)
  const downAt = useRef<{ x: number; y: number } | null>(null)

  // -- making notes from the selection ---------------------------------------------------------------

  const fromSelection = useCallback(
    async (action: SelectionAction, color?: ColorName): Promise<boolean> => {
      const c = ctl.current
      const sel = c?.selection()
      if (!c?.doc || !sel) return false
      const settings = ui().settings
      const first = sel.rects[0]
      const doc = c.doc
      const [where, pageLabel] = await Promise.all([locatePassage(doc, first), printedPage(doc, first.p)])
      const entry = makeEntry({
        kind: 'text',
        quote: cleanQuote(sel.text, settings?.dehyphenate !== false),
        color: color ?? ui().color,
        highlight: action !== 'note',
        listed: action !== 'highlight',
        anchor: { type: 'pdf', page: first.p, pageLabel, rects: sel.rects, paragraph: where.paragraph, section: where.section },
      })
      c.clearSelection()
      setBar(null)
      addEntry(item.id, entry)
      if (entry.listed) requestFocus(entry, settings?.focusCommentOnAdd !== false)
      else useUi.setState({ activeEntryId: entry.id })
      // The picture of the passage's place on the page, kept for exports.
      const onPage = sel.rects.filter((r) => r.p === first.p)
      renderRegion(doc, first.p, passageCrop(onPage, where.block, where.layout.lines), onPage, COLORS[entry.color].mark)
        .then((png) => saveScreenshot(item, entry, png))
        .then((screenshot) => updateEntry(item.id, entry.id, { screenshot }))
        .catch(() => {})
      return true
    },
    [item],
  )

  const addArea = useCallback(
    async (pageNo: number, box: { x: number; y: number; w: number; h: number }) => {
      const c = ctl.current
      if (!c?.doc) return
      const doc = c.doc
      const rect: NRect = { p: pageNo, ...box }
      const [where, pageLabel] = await Promise.all([locatePassage(doc, rect), printedPage(doc, pageNo)])
      const text = await textInArea(doc, pageNo, box).catch(() => '')
      const entry = makeEntry({
        kind: 'area',
        highlight: true,
        listed: true,
        quote: text.length > 12 ? cleanQuote(text) : undefined,
        anchor: { type: 'pdf', page: pageNo, pageLabel, rects: [rect], paragraph: where.paragraph, section: where.section },
      })
      addEntry(item.id, entry)
      requestFocus(entry, ui().settings?.focusCommentOnAdd !== false)
      try {
        const png = await renderRegion(doc, pageNo, box, [], '', 3)
        updateEntry(item.id, entry.id, { screenshot: await saveScreenshot(item, entry, png) })
      } catch (err) {
        toast(`The snapshot could not be saved: ${errorMessage(err)}`, { tone: 'error' })
      }
    },
    [item],
  )

  const addPin = useCallback(
    async (pt: PagePoint) => {
      const doc = ctl.current?.doc
      const pageLabel = doc ? await printedPage(doc, pt.page) : undefined
      const entry = makeEntry({ kind: 'note', listed: true, anchor: { type: 'pdf', page: pt.page, pageLabel, rects: [{ p: pt.page, x: pt.x, y: pt.y, w: 0.02, h: 0.015 }] } })
      addEntry(item.id, entry)
      requestFocus(entry, true)
    },
    [item],
  )

  const copySelection = useCallback(
    async (withCitation: boolean) => {
      const c = ctl.current
      const sel = c?.selection()
      if (!c || !sel) return
      setBar(null)
      const text = cleanQuote(sel.text, ui().settings?.dehyphenate !== false)
      let cite = ''
      if (withCitation) {
        const fresh = itemById(item.id) ?? item
        const page = sel.rects[0].p
        // The citation gives the page number printed on the page, as the note would.
        const pageLabel = c.doc ? await printedPage(c.doc, page) : undefined
        cite = ` ${inTextCitation(fresh, makeEntry({ kind: 'text', anchor: { type: 'pdf', page, pageLabel, rects: sel.rects } }))}`
      }
      await copyRich(`<p>“${escapeHtml(text)}”${escapeHtml(cite)}</p>`, `“${text}”${cite}`)
      toast('Copied', { ms: 1200 })
    },
    [item],
  )

  // -- the controller -------------------------------------------------------------------------------

  useEffect(() => {
    const c = new PdfController(scroll.current!, {
      onPage: (p, n) => {
        setPage(p)
        setPages(n)
        useUi.setState((s) => ({ viewer: { ...s.viewer, page: p, pages: n } }))
      },
      onScale: (s) => {
        setZoom(s * 100)
        useUi.setState((st) => ({ viewer: { ...st.viewer, zoom: s * 100 } }))
      },
      onFind: setFindStatus,
    })
    ctl.current = c
    let cancelled = false
    setState('loading')
    call<Uint8Array>('project:readFile', item.file)
      .then((bytes) => (cancelled ? undefined : c.load(bytes, savedView(item.id))))
      .then(() => !cancelled && setState('ready'))
      .catch((err) => {
        if (cancelled) return
        setState('error')
        setError(errorMessage(err))
      })

    const api: ViewerApi = {
      itemId: item.id,
      goToEntry: (e) => c.goToEntry(e),
      entryHere: () => {
        const sel = c.selection()
        const all = useProject.getState().notes[item.id]?.entries ?? []
        if (sel) {
          const r = sel.rects[0]
          const hit = all.find((e) => e.listed && e.anchor?.type === 'pdf' && e.anchor.rects.some((x) => x.p === r.p && Math.abs(x.y - r.y) < 0.01))
          if (hit) return hit
        }
        // The note nearest the middle of what is on screen.
        const mid = c.container.scrollTop + c.container.clientHeight / 2
        let best: Entry | null = null
        let bestDist = Infinity
        for (const e of all) {
          const a = e.anchor
          if (!e.listed || a?.type !== 'pdf') continue
          const div = c.pageElement(a.page)
          if (!div) continue
          const y = div.offsetTop + (a.rects[0]?.y ?? 0) * div.clientHeight
          const d = Math.abs(y - mid)
          if (d < bestDist) {
            bestDist = d
            best = e
          }
        }
        return best
      },
      applySelection: (action) => fromSelection(action),
      hasSelection: () => !!c.selection(),
      currentPage: () => c.page,
      pageLabel: (p) => (c.doc ? printedPage(c.doc, p) : Promise.resolve(undefined)),
      zoomIn: () => c.zoomIn(),
      zoomOut: () => c.zoomOut(),
      setZoom: (z) => c.setZoom(z),
      goToPage: (p) => c.goToPage(p),
      find: (q, again) => c.find(q, again ?? null),
      clearFind: () => c.clearFind(),
    }
    viewerBus.set(api)
    useUi.setState((s) => ({ viewer: { ...s.viewer, kind: item.type, canZoom: true, canAnnotate: true } }))
    return () => {
      cancelled = true
      if (c.doc) saveView(item.id, c.viewState())
      viewerBus.clear(api)
      c.destroy()
      ctl.current = null
      useUi.setState({ viewer: IDLE_VIEWER })
    }
  }, [item.id, item.sha1, item.file, fromSelection])

  useEffect(() => {
    ctl.current?.setEntries(entries ?? [], activeEntryId)
  }, [entries, activeEntryId, state])

  // Show a note's place when asked from the notes, the search or the ← arrow.
  useEffect(() => {
    if (state !== 'ready' || !navRequest || navRequest.itemId !== item.id) return
    const entry = entries?.find((e) => e.id === navRequest.entryId)
    if (entry) {
      // The pages may still be laying out just after opening.
      setTimeout(() => ctl.current?.goToEntry(entry), 80)
    }
    useUi.setState({ navRequest: null })
  }, [navRequest, state, entries, item.id])

  // Open at a page and find words there, when asked by the project search.
  useEffect(() => {
    if (state !== 'ready' || !findRequest || findRequest.itemId !== item.id) return
    const c = ctl.current
    c?.goToPage(findRequest.page)
    setFindInitial(findRequest.query)
    setTimeout(() => c?.find(findRequest.query), 60)
    useUi.setState({ findRequest: null, findOpen: true })
  }, [findRequest, state, item.id])

  // -- the mouse ------------------------------------------------------------------------------------

  const placeBar = () => {
    const c = ctl.current
    const end = c?.selectionEnd()
    const box = body.current?.getBoundingClientRect()
    if (!c || !end || !box) return setBar(null)
    const width = 520
    let x = end.right - box.left - width / 2
    x = Math.max(8, Math.min(box.width - width - 8, x))
    let y = end.bottom - box.top + 8
    if (y > box.height - 50) y = end.top - box.top - 46
    setBar({ x, y })
  }

  const onMouseDown = (e: ReactMouseEvent) => {
    downAt.current = { x: e.clientX, y: e.clientY }
    if (e.button !== 0) return
    if (tool !== 'area') {
      if (!(e.target as Element).closest('[role=toolbar]')) setBar(null)
      return
    }
    const c = ctl.current
    const pt = c?.pagePoint(e)
    if (!c || !pt) return
    e.preventDefault()
    const div = c.pageElement(pt.page)!
    const el = document.createElement('div')
    el.className = 'frn-rubber'
    div.append(el)
    rubber.current = { page: pt.page, el, x0: pt.x, y0: pt.y, div }
    const move = (ev: MouseEvent) => {
      const r = rubber.current
      if (!r) return
      const box = r.div.getBoundingClientRect()
      const x = Math.max(0, Math.min(1, (ev.clientX - box.left) / box.width))
      const y = Math.max(0, Math.min(1, (ev.clientY - box.top) / box.height))
      r.el.style.cssText = `left:${Math.min(r.x0, x) * 100}%;top:${Math.min(r.y0, y) * 100}%;width:${Math.abs(x - r.x0) * 100}%;height:${Math.abs(y - r.y0) * 100}%`
      r.el.dataset.x = String(x)
      r.el.dataset.y = String(y)
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      const r = rubber.current
      rubber.current = null
      if (!r) return
      r.el.remove()
      const x = Number(r.el.dataset.x ?? r.x0)
      const y = Number(r.el.dataset.y ?? r.y0)
      const box = { x: Math.min(r.x0, x), y: Math.min(r.y0, y), w: Math.abs(x - r.x0), h: Math.abs(y - r.y0) }
      if (box.w < 0.015 || box.h < 0.01) return
      void addArea(r.page, box)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const onMouseUp = (e: ReactMouseEvent) => {
    if (e.button !== 0 || tool === 'area') return
    const moved = downAt.current ? Math.hypot(e.clientX - downAt.current.x, e.clientY - downAt.current.y) : 0
    // Wait for the browser to finish the selection.
    setTimeout(() => {
      const c = ctl.current
      if (!c) return
      const sel = c.selection()
      useUi.setState((s) => ({ viewer: { ...s.viewer, hasSelection: !!sel } }))
      if (sel) {
        if (tool === 'highlight' || tool === 'highlightNote' || tool === 'note') void fromSelection(tool)
        else placeBar()
        return
      }
      setBar(null)
      // A click on a highlight or a pin picks its note.
      if (moved < 4 && e.detail === 1) {
        const pin = (e.target as Element).closest<HTMLElement>('.frn-pin')
        const id = pin?.dataset.entry
        const entry = id ? entries?.find((x) => x.id === id) : (() => {
          const pt = c.pagePoint(e)
          return pt ? c.entryAt(pt) : null
        })()
        if (entry?.listed) requestFocus(entry)
        else if (entry) useUi.setState({ activeEntryId: entry.id })
      }
    }, 0)
  }

  const onDoubleClick = (e: ReactMouseEvent) => {
    if (tool === 'area') return
    const c = ctl.current
    const pt = c?.pagePoint(e)
    if (!c || !pt) return
    void c.noteNear(pt).then((entry) => {
      if (entry) {
        c.clearSelection()
        setBar(null)
        requestFocus(entry)
        c.flash(entry.id)
        return
      }
      const plain = c.entryAt(pt)
      if (plain) {
        toast('This highlight is not in your notes yet.', { action: { label: 'Add to Notes', run: () => (updateEntry(item.id, plain.id, { listed: true }), requestFocus(plain.id, true)) } })
      } else {
        toast(`There are no notes near this place on page ${pt.page}.`, { ms: 2400 })
      }
    })
  }

  const onContextMenu = (e: ReactMouseEvent) => {
    e.preventDefault()
    const c = ctl.current
    if (!c) return
    // The menu offers everything the selection bar does.
    setBar(null)
    const sel = c.selection()
    const pt = c.pagePoint(e)
    const pinId = (e.target as Element).closest<HTMLElement>('.frn-pin')?.dataset.entry
    const hit = pinId ? entries?.find((x) => x.id === pinId) ?? null : pt ? c.entryAt(pt) : null
    let menu: MenuItem[]
    if (sel) {
      menu = [
        { label: 'Highlight', icon: <Highlighter size={14} />, shortcut: 'Ctrl+H', onClick: () => void fromSelection('highlight') },
        { label: 'Highlight and Add to Notes', icon: <SquarePen size={14} />, shortcut: 'Ctrl+Shift+H', onClick: () => void fromSelection('highlightNote') },
        { label: 'Add to Notes', icon: <MessageSquarePlus size={14} />, shortcut: 'Ctrl+Shift+A', onClick: () => void fromSelection('note') },
        {
          label: 'Highlight in Colour',
          items: COLOR_NAMES.map((cn) => ({
            label: COLORS[cn].label,
            icon: <span className="block h-3 w-3 rounded-full" style={{ background: COLORS[cn].line }} />,
            onClick: () => {
              setColor(cn)
              void fromSelection('highlight', cn)
            },
          })),
        },
        { separator: true },
        { label: 'Copy', icon: <Copy size={14} />, shortcut: 'Ctrl+C', onClick: () => copySelection(false) },
        { label: 'Copy with Citation', icon: <Copy size={14} />, onClick: () => copySelection(true) },
      ]
    } else if (hit) {
      menu = [
        hit.listed
          ? { label: 'Show in Notes', icon: <StickyNote size={14} />, onClick: () => requestFocus(hit) }
          : { label: 'Add to Notes', icon: <MessageSquarePlus size={14} />, onClick: () => (updateEntry(item.id, hit.id, { listed: true }), requestFocus(hit.id, true)) },
        {
          label: 'Colour',
          items: COLOR_NAMES.map((cn) => ({
            label: COLORS[cn].label,
            checked: hit.color === cn,
            icon: hit.color === cn ? undefined : <span className="block h-3 w-3 rounded-full" style={{ background: COLORS[cn].line }} />,
            onClick: () => updateEntry(item.id, hit.id, { color: cn }),
          })),
        },
        ...(hit.quote ? [{ label: 'Copy Text', icon: <Copy size={14} />, onClick: () => void copyRich(escapeHtml(hit.quote!), hit.quote!).then(() => toast('Copied', { ms: 1200 })) }] : []),
        { separator: true },
        ...(hit.highlight && hit.listed && hit.kind === 'text'
          ? [{ label: 'Remove Highlight, Keep Note', onClick: () => updateEntry(item.id, hit.id, { highlight: false }) }]
          : []),
        { label: hit.listed ? 'Delete Note' : 'Remove Highlight', icon: <Trash2 size={14} />, danger: true, onClick: () => deleteEntry(item.id, hit.id) },
      ]
    } else {
      menu = [
        ...(pt ? [{ label: 'Add a Note Here', icon: <StickyNote size={14} />, onClick: () => void addPin(pt) }] : []),
        ...(pt
          ? [
              {
                label: 'Show Notes Near Here',
                onClick: () =>
                  void c.noteNear(pt).then((en) => (en ? (requestFocus(en), c.flash(en.id)) : toast(`There are no notes near this place on page ${pt.page}.`))),
              },
            ]
          : []),
        { label: 'Snapshot of an Area', icon: <Camera size={14} />, onClick: () => useUi.setState({ tool: 'area' }) },
        { separator: true },
        { label: 'Zoom In', icon: <ZoomIn size={14} />, shortcut: 'Ctrl+=', onClick: () => c.zoomIn() },
        { label: 'Zoom Out', icon: <ZoomOut size={14} />, shortcut: 'Ctrl+-', onClick: () => c.zoomOut() },
        { label: 'Fit Width', shortcut: 'Ctrl+2', onClick: () => c.setZoom('page-width') },
        { label: 'Fit Page', shortcut: 'Ctrl+0', onClick: () => c.setZoom('page-fit') },
      ]
    }
    showContextMenu(e.clientX, e.clientY, menu)
  }

  // Ctrl+wheel zooms, as in any PDF reader.
  useEffect(() => {
    const el = scroll.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      if (e.deltaY < 0) ctl.current?.zoomIn()
      else ctl.current?.zoomOut()
    }
    const hide = () => setBar(null)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('scroll', hide, { passive: true })
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('scroll', hide)
    }
  }, [])

  // Esc goes back to selecting, and puts the selection toolbar away.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      setBar(null)
      if (ui().tool !== 'select') useUi.setState({ tool: 'select' })
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const web = item.type === 'web'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="viewer-bar flex h-9 flex-none items-center gap-1 overflow-hidden border-b border-line bg-panel px-2">
        <div className="viewer-tools flex flex-none items-center gap-1">
          <ToolButtons />
          <span className="mx-1.5 h-5 w-px bg-line" />
        </div>
        <PageNav page={page} pages={pages} onGo={(p) => ctl.current?.goToPage(p)} />
        <span className="flex-1" />
        <ZoomControl
          zoom={zoom}
          onZoom={(v) => {
            const c = ctl.current
            if (!c) return
            if (v === 'in') c.zoomIn()
            else if (v === 'out') c.zoomOut()
            else c.setZoom(v)
          }}
        />
        <button type="button" className="icon-btn" title={`Find in this document (${shortcutLabel('Ctrl+F')})`} aria-pressed={findOpen} onClick={() => useUi.setState({ findOpen: !findOpen })}>
          <SearchIcon />
        </button>
      </div>
      {web && item.meta?.url && (
        <div className="flex flex-none items-center gap-2 border-b border-line bg-panel2 px-3 py-1 text-[11.5px] text-muted">
          <span className="truncate">
            Snapshot of <span className="text-fg2">{item.meta.url}</span>
            {item.meta.accessed && `, captured ${new Date(item.meta.accessed).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`}
          </span>
          <button type="button" className="ml-auto flex-none text-accent hover:underline" onClick={() => void call('shell:openExternal', item.meta!.url)}>
            Open the live page
          </button>
        </div>
      )}
      <div ref={body} className="relative min-h-0 flex-1">
        <div
          ref={scroll}
          className={`pdf-scroll tool-${tool} ${darkPages ? 'dark-pages' : ''}`}
          onMouseDown={onMouseDown}
          onMouseUp={onMouseUp}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
          tabIndex={-1}
        >
          <div className="pdfViewer" />
        </div>
        {state === 'loading' && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <Loader2 size={26} className="animate-spin text-muted" />
          </div>
        )}
        {state === 'error' && (
          <div className="absolute inset-0 grid place-items-center p-8">
            <div className="max-w-md text-center">
              <TriangleAlert size={28} className="mx-auto mb-2 text-danger" />
              <p className="mb-1 font-semibold">This PDF could not be opened.</p>
              <p className="selectable text-[12.5px] text-muted">{error}</p>
            </div>
          </div>
        )}
        {findOpen && (
          <FindBar
            status={findStatus}
            initial={findInitial}
            onFind={(q, again) => ctl.current?.find(q, again)}
            onClose={() => {
              ctl.current?.clearFind()
              setFindStatus(null)
              useUi.setState({ findOpen: false })
            }}
          />
        )}
        {bar && tool === 'select' && <SelectionBar x={bar.x} y={bar.y} onAction={(a, c) => void fromSelection(a, c)} onCopy={copySelection} />}
        {tool !== 'select' && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-full bg-fg/85 px-3.5 py-1.5 text-[12px] text-bg shadow-lg">
            {tool === 'area'
              ? 'Drag over a figure or table to keep a picture of it. Esc to stop.'
              : tool === 'highlight'
                ? 'Select text to highlight it. Esc to stop.'
                : tool === 'highlightNote'
                  ? 'Select text to highlight it and add it to your notes. Esc to stop.'
                  : 'Select text to add it to your notes. Esc to stop.'}
          </div>
        )}
      </div>
    </div>
  )
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  )
}
