/**
 * The PDF viewer: pdf.js's own viewer (page layout, text selection, links and
 * find) with the project's highlights, note pins and area snapshots drawn on
 * its pages, and the geometry to turn a selection into a place on a page.
 */
import { pdfjs, openPdf, closePdf, analyzePage, blockAt, type PDFDocumentProxy } from '../../lib/pdf'
import { EventBus, PDFFindController, PDFLinkService, PDFViewer, LinkTarget } from 'pdfjs-dist/web/pdf_viewer.mjs'
import type { Entry, NRect } from '../../types'
import { COLORS } from '../../lib/colors'
import { htmlToText } from '../../lib/util'

export interface ViewState {
  page: number
  top: number
  zoom: string
}

export interface FindStatus {
  current: number
  total: number
  state: 'found' | 'notfound' | 'wrapped' | 'pending'
}

interface Events {
  onPage: (page: number, pages: number) => void
  onScale: (scale: number) => void
  onFind: (status: FindStatus) => void
}

export interface PagePoint {
  page: number
  x: number
  y: number
}

const PIN_ICON =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'

/** Joins the pieces of one line of a selection into one rectangle per line. */
export function mergeRects(rects: NRect[]): NRect[] {
  const sorted = [...rects].sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x)
  const out: NRect[] = []
  for (const r of sorted) {
    const line = out.find(
      (o) =>
        o.p === r.p &&
        Math.abs(o.y + o.h / 2 - (r.y + r.h / 2)) < Math.min(o.h, r.h) * 0.55 &&
        r.x <= o.x + o.w + 0.015 &&
        r.x + r.w >= o.x - 0.015,
    )
    if (line) {
      const x0 = Math.min(line.x, r.x)
      const y0 = Math.min(line.y, r.y)
      const x1 = Math.max(line.x + line.w, r.x + r.w)
      const y1 = Math.max(line.y + line.h, r.y + r.h)
      Object.assign(line, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
    } else out.push({ ...r })
  }
  return out
}

const FIND_STATES: FindStatus['state'][] = ['found', 'notfound', 'wrapped', 'pending']

export class PdfController {
  readonly eventBus = new EventBus()
  readonly linkService: PDFLinkService
  readonly findController: PDFFindController
  readonly viewer: PDFViewer
  doc: PDFDocumentProxy | null = null
  private entries: Entry[] = []
  private activeId: string | null = null
  private flashing: { id: string; until: number } | null = null
  private destroyed = false
  private pendingView: ViewState | null = null
  private lastQuery = ''
  private resizer: ResizeObserver
  private lastWidth = 0

  constructor(
    readonly container: HTMLDivElement,
    private events: Events,
  ) {
    this.linkService = new PDFLinkService({ eventBus: this.eventBus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer' })
    this.findController = new PDFFindController({ eventBus: this.eventBus, linkService: this.linkService })
    this.viewer = new PDFViewer({
      container,
      eventBus: this.eventBus,
      linkService: this.linkService,
      findController: this.findController,
      removePageBorders: true,
      textLayerMode: 1,
      annotationMode: pdfjs.AnnotationMode.ENABLE,
    })
    this.linkService.setViewer(this.viewer)

    // "Fit width" and "fit page" follow the panel as it is resized.
    let frame = 0
    this.resizer = new ResizeObserver(() => {
      const width = container.clientWidth
      if (!width || Math.abs(width - this.lastWidth) < 2) return
      this.lastWidth = width
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const value = this.viewer.currentScaleValue
        if (this.doc && (value === 'page-width' || value === 'page-fit' || value === 'auto')) this.viewer.currentScaleValue = value
      })
    })
    this.resizer.observe(container)

    this.eventBus.on('pagesinit', () => {
      const view = this.pendingView
      this.viewer.currentScaleValue = view?.zoom || 'page-width'
      if (view && view.page > 1) {
        requestAnimationFrame(() => this.restoreView(view))
      }
      this.events.onPage(this.viewer.currentPageNumber, this.viewer.pagesCount)
    })
    const decorate = ({ pageNumber }: { pageNumber: number }) => this.decorate(pageNumber)
    this.eventBus.on('pagerendered', decorate)
    this.eventBus.on('textlayerrendered', decorate)
    this.eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => this.events.onPage(pageNumber, this.viewer.pagesCount))
    this.eventBus.on('scalechanging', ({ scale }: { scale: number }) => this.events.onScale(scale))
    this.eventBus.on('updatefindcontrolstate', (e: { state: number; matchesCount?: { current: number; total: number } }) =>
      this.events.onFind({ state: FIND_STATES[e.state] ?? 'pending', current: e.matchesCount?.current ?? 0, total: e.matchesCount?.total ?? 0 }),
    )
    this.eventBus.on('updatefindmatchescount', (e: { matchesCount: { current: number; total: number } }) =>
      this.events.onFind({ state: e.matchesCount.total ? 'found' : 'notfound', current: e.matchesCount.current, total: e.matchesCount.total }),
    )
  }

  async load(bytes: Uint8Array, view: ViewState | null) {
    const doc = await openPdf(bytes)
    if (this.destroyed) {
      closePdf(doc)
      return
    }
    this.doc = doc
    this.pendingView = view
    this.viewer.setDocument(doc)
    this.linkService.setDocument(doc, null)
  }

  destroy() {
    this.destroyed = true
    this.resizer.disconnect()
    try {
      this.viewer.setDocument(null as unknown as PDFDocumentProxy)
      this.linkService.setDocument(null, null)
    } catch {
      /* already torn down */
    }
    closePdf(this.doc)
    this.doc = null
  }

  // -- where the reader is ------------------------------------------------------------------------

  viewState(): ViewState {
    const page = this.viewer.currentPageNumber || 1
    const view = this.viewer.getPageView(page - 1)
    const div = view?.div as HTMLElement | undefined
    const top = div ? (this.container.scrollTop - div.offsetTop) / Math.max(1, div.clientHeight) : 0
    return { page, top, zoom: String(this.viewer.currentScaleValue || 'page-width') }
  }

  private restoreView(view: ViewState) {
    const div = this.viewer.getPageView(view.page - 1)?.div as HTMLElement | undefined
    if (div) this.container.scrollTop = div.offsetTop + view.top * div.clientHeight
  }

  get page() {
    return this.viewer.currentPageNumber || 1
  }

  get pages() {
    return this.viewer.pagesCount
  }

  goToPage(page: number) {
    if (page >= 1 && page <= this.viewer.pagesCount) this.viewer.currentPageNumber = page
  }

  zoomIn() {
    this.viewer.increaseScale()
  }

  zoomOut() {
    this.viewer.decreaseScale()
  }

  setZoom(value: number | 'page-width' | 'page-fit' | 'actual') {
    this.viewer.currentScaleValue = value === 'actual' ? 'page-actual' : typeof value === 'number' ? String(value) : value
  }

  // -- finding words --------------------------------------------------------------------------------

  find(query: string, again: 'next' | 'previous' | null = null) {
    const type = again && query === this.lastQuery ? 'again' : ''
    this.lastQuery = query
    this.eventBus.dispatch('find', {
      source: this,
      type,
      query,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: again === 'previous',
      matchDiacritics: false,
    })
  }

  clearFind() {
    this.lastQuery = ''
    this.eventBus.dispatch('findbarclose', { source: this })
  }

  // -- highlights and pins --------------------------------------------------------------------------

  setEntries(entries: Entry[], activeId: string | null) {
    this.entries = entries
    this.activeId = activeId
    this.redraw()
  }

  flash(id: string) {
    this.flashing = { id, until: Date.now() + 1700 }
    this.redraw()
  }

  private redraw() {
    for (let i = 0; i < this.viewer.pagesCount; i++) {
      const div = this.viewer.getPageView(i)?.div as HTMLElement | undefined
      if (div?.querySelector(':scope > .frn-marks')) this.decorate(i + 1)
    }
  }

  private decorate(pageNumber: number) {
    const div = this.viewer.getPageView(pageNumber - 1)?.div as HTMLElement | undefined
    if (!div) return
    let marks = div.querySelector<HTMLElement>(':scope > .frn-marks')
    if (!marks) {
      marks = document.createElement('div')
      marks.className = 'frn-marks'
      const canvas = div.querySelector(':scope > .canvasWrapper')
      if (canvas) canvas.after(marks)
      else div.prepend(marks)
    }
    let pins = div.querySelector<HTMLElement>(':scope > .frn-pins')
    if (!pins) {
      pins = document.createElement('div')
      pins.className = 'frn-pins'
      div.append(pins)
    }
    const flashing = this.flashing && Date.now() < this.flashing.until ? this.flashing.id : null
    const markEls: HTMLElement[] = []
    const pinEls: HTMLElement[] = []
    let corner = 0
    for (const e of this.entries) {
      const a = e.anchor
      if (a?.type !== 'pdf') continue
      const color = COLORS[e.color]
      const rects = a.rects.filter((r) => r.p === pageNumber)
      if (e.kind === 'note') {
        if (a.page !== pageNumber || !e.listed) continue
        const r = rects[0]
        const pin = document.createElement('div')
        pin.className = `frn-pin${e.id === flashing ? ' flash' : ''}`
        pin.dataset.entry = e.id
        pin.style.left = `${(r ? r.x : 0.955) * 100}%`
        pin.style.top = `${r ? r.y * 100 : 3 + corner++ * 3.2}%`
        pin.style.setProperty('--mark-line', color.line)
        pin.innerHTML = PIN_ICON
        pin.title = htmlToText(e.comment).slice(0, 300) || 'Note'
        pinEls.push(pin)
        continue
      }
      if (!e.highlight && !e.listed) continue
      for (const r of rects) {
        const m = document.createElement('div')
        m.className = `frn-mark${e.kind === 'area' ? ' area' : e.highlight ? '' : ' note-only'}${e.id === this.activeId ? ' active' : ''}${e.id === flashing ? ' flash' : ''}`
        m.dataset.entry = e.id
        m.style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%;background:${color.mark};--mark-line:${color.line}`
        markEls.push(m)
      }
    }
    marks.replaceChildren(...markEls)
    pins.replaceChildren(...pinEls)
  }

  /** Scrolls to a note's place and makes it flash. */
  goToEntry(entry: Entry) {
    const a = entry.anchor
    if (a?.type !== 'pdf') return
    const div = this.viewer.getPageView(a.page - 1)?.div as HTMLElement | undefined
    if (!div) return
    const r = a.rects.find((x) => x.p === a.page)
    const top = div.offsetTop + (r ? r.y * div.clientHeight : 0) - this.container.clientHeight * 0.3
    this.container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
    if (r) {
      const left = div.offsetLeft + r.x * div.clientWidth - 40
      const right = div.offsetLeft + (r.x + r.w) * div.clientWidth + 40
      if (left < this.container.scrollLeft || right > this.container.scrollLeft + this.container.clientWidth) this.container.scrollTo({ left: Math.max(0, left) })
    }
    this.flash(entry.id)
  }

  // -- points, selections and hits ----------------------------------------------------------------------

  /** Where on which page a mouse event happened, as fractions of the page. */
  pagePoint(e: { target: EventTarget | null; clientX: number; clientY: number }): PagePoint | null {
    const pageDiv = (e.target as Element | null)?.closest?.('.page') as HTMLElement | null
    const page = Number(pageDiv?.dataset.pageNumber)
    if (!pageDiv || !page) return null
    const r = pageDiv.getBoundingClientRect()
    return { page, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  pageElement(page: number): HTMLElement | null {
    return (this.viewer.getPageView(page - 1)?.div as HTMLElement | undefined) ?? null
  }

  /** The highlight under a point, the one drawn last when several overlap. */
  entryAt(pt: PagePoint): Entry | null {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i]
      const a = e.anchor
      if (a?.type !== 'pdf' || e.kind === 'note' || (!e.highlight && !e.listed)) continue
      for (const r of a.rects) {
        if (r.p === pt.page && pt.x >= r.x - 0.003 && pt.x <= r.x + r.w + 0.003 && pt.y >= r.y - 0.004 && pt.y <= r.y + r.h + 0.004) return e
      }
    }
    return null
  }

  /**
   * The note for a place on a page: the highlight under it, else a note in
   * the same paragraph, else the nearest note on the page, else a note about
   * the page as a whole.
   */
  async noteNear(pt: PagePoint): Promise<Entry | null> {
    const direct = this.entryAt(pt)
    if (direct?.listed) return direct
    const onPage = this.entries.filter((e) => e.listed && e.anchor?.type === 'pdf' && e.anchor.rects.some((r) => r.p === pt.page))
    if (this.doc && onPage.length) {
      const layout = await analyzePage(this.doc, pt.page)
      const hit = blockAt(layout, pt.x, pt.y)
      if (hit) {
        const b = hit.block
        const inBlock = onPage.find((e) =>
          (e.anchor as { rects: NRect[] }).rects.some((r) => r.p === pt.page && r.x < b.x1 && r.x + r.w > b.x0 && r.y < b.y1 && r.y + r.h > b.y0),
        )
        if (inBlock) return inBlock
      }
    }
    let best: Entry | null = null
    let bestDist = 0.12
    for (const e of onPage) {
      for (const r of (e.anchor as { rects: NRect[] }).rects) {
        if (r.p !== pt.page) continue
        const dy = pt.y < r.y ? r.y - pt.y : pt.y > r.y + r.h ? pt.y - (r.y + r.h) : 0
        const dx = pt.x < r.x ? r.x - pt.x : pt.x > r.x + r.w ? pt.x - (r.x + r.w) : 0
        const d = dy + dx * 0.25
        if (d < bestDist) {
          bestDist = d
          best = e
        }
      }
    }
    if (best) return best
    return this.entries.find((e) => e.listed && e.anchor?.type === 'pdf' && e.anchor.page === pt.page && !e.anchor.rects.length) ?? null
  }

  /** The text selected in the document, and its rectangles on each page. */
  selection(): { text: string; rects: NRect[] } | null {
    const sel = document.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null
    const range = sel.getRangeAt(0)
    if (!this.container.contains(range.commonAncestorContainer)) return null
    const text = sel.toString()
    if (!text.trim()) return null
    const pageOf = (n: Node) => Number((n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement)?.closest<HTMLElement>('.page')?.dataset.pageNumber)
    const first = pageOf(range.startContainer) || this.page
    const last = pageOf(range.endContainer) || first
    const boxes = new Map<number, DOMRect>()
    for (let p = Math.min(first, last); p <= Math.max(first, last); p++) {
      const div = this.pageElement(p)
      if (div) boxes.set(p, div.getBoundingClientRect())
    }
    const rects: NRect[] = []
    for (const cr of Array.from(range.getClientRects())) {
      if (cr.width < 1 || cr.height < 1) continue
      const cx = cr.left + cr.width / 2
      const cy = cr.top + cr.height / 2
      for (const [p, pr] of boxes) {
        if (cx < pr.left || cx > pr.right || cy < pr.top || cy > pr.bottom) continue
        // A box as tall as several lines is an element around them, not a line of text.
        if (cr.height > pr.height * 0.06 || cr.width > pr.width * 0.97) break
        rects.push({ p, x: (cr.left - pr.left) / pr.width, y: (cr.top - pr.top) / pr.height, w: cr.width / pr.width, h: cr.height / pr.height })
        break
      }
    }
    const merged = mergeRects(rects)
    return merged.length ? { text, rects: merged } : null
  }

  /** The screen rectangle of the end of the selection, for placing the selection toolbar. */
  selectionEnd(): DOMRect | null {
    const sel = document.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null
    const rects = Array.from(sel.getRangeAt(0).getClientRects()).filter((r) => r.width > 0 && r.height > 0 && r.height < 80)
    return rects[rects.length - 1] ?? null
  }

  clearSelection() {
    document.getSelection()?.removeAllRanges()
  }
}
