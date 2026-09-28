/**
 * PDF: loading documents with pdf.js, reading their text, working out where
 * the paragraphs and section headings are on a page, and drawing part of a
 * page as a picture.
 */
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { NRect, SourceMeta } from '../types'
import { canvasToPng, clamp } from './util'
import { parseAuthors } from './citation'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
// pdf.js's own viewer components find the library here.
;(globalThis as unknown as { pdfjsLib: typeof pdfjs }).pdfjsLib = pdfjs

export { pdfjs }
export type { PDFDocumentProxy, PDFPageProxy }

const assets = new URL('pdfjs/', document.baseURI).href

/** Where pdf.js finds its character maps, standard fonts and image decoders. */
export const PDF_OPTIONS = {
  cMapUrl: `${assets}cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${assets}standard_fonts/`,
  wasmUrl: `${assets}wasm/`,
  iccUrl: `${assets}iccs/`,
  isEvalSupported: false,
  enableXfa: false,
}

export async function openPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  // pdf.js hands the buffer to its worker; a copy leaves the caller's intact.
  return pdfjs.getDocument({ data: bytes.slice(), ...PDF_OPTIONS }).promise
}

export function closePdf(doc: PDFDocumentProxy | null | undefined) {
  if (!doc) return
  try {
    void doc.loadingTask.destroy()
  } catch {
    /* already closed */
  }
}

interface TextItemLike {
  str: string
  transform: number[]
  width: number
  hasEOL: boolean
}

const isTextItem = (it: unknown): it is TextItemLike => !!it && typeof (it as TextItemLike).str === 'string'

// -- text for searching ------------------------------------------------------------------------

/** The text of each page, for the project search. */
export async function pageTexts(doc: PDFDocumentProxy, limit = doc.numPages): Promise<string[]> {
  const out: string[] = []
  for (let i = 1; i <= Math.min(limit, doc.numPages); i++) {
    try {
      const page = await doc.getPage(i)
      const tc = await page.getTextContent()
      let s = ''
      for (const it of tc.items) {
        if (!isTextItem(it)) continue
        s += it.str
        if (it.hasEOL) s += '\n'
      }
      out.push(s)
      page.cleanup()
    } catch {
      out.push('')
    }
  }
  return out
}

// -- the layout of a page ----------------------------------------------------------------------

/**
 * A block of text on a page: a paragraph, a heading, or something in the
 * margin such as a running head or page number. Coordinates are fractions of
 * the page's width and height, from its top left corner.
 */
export interface Block {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Font size in points. */
  size: number
  text: string
  lines: number
  role: 'body' | 'heading' | 'title' | 'margin' | 'small'
  /** The paragraph number on the page, for body text. */
  number?: number
}

/** A line of text on a page, as fractions of the page from its top left corner. */
export interface LineBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface PageLayout {
  page: number
  blocks: Block[]
  /** Every line of text on the page, from the top. */
  lines: LineBox[]
  /** The size of the body text in points. */
  body: number
}

interface Line {
  x0: number
  x1: number
  top: number
  bottom: number
  base: number
  size: number
  text: string
  chars: number
  weighted: number
}

const HEADING_WORDS =
  /^(abstract|introduction|background|related work|literature review|theoretical framework|methods?|methodology|materials and methods|research design|data|results?|findings|discussion|conclusions?|references|bibliography|acknowledge?ments?|appendix|appendices|limitations|future work|summary|keywords|implications)\b/i
const NUMBERED_HEADING = /^((\d{1,2}(\.\d{1,2}){0,3})|([IVX]{1,5})|([A-H]))[.)]?\s+[A-ZÀ-ɏ][^]{1,90}$/

const layouts = new WeakMap<PDFDocumentProxy, Map<number, Promise<PageLayout>>>()

/** Works out the paragraphs and headings of a page. Cached per document. */
export function analyzePage(doc: PDFDocumentProxy, pageNo: number): Promise<PageLayout> {
  let map = layouts.get(doc)
  if (!map) layouts.set(doc, (map = new Map()))
  let job = map.get(pageNo)
  if (!job) {
    job = buildLayout(doc, pageNo).catch(() => ({ page: pageNo, blocks: [], lines: [], body: 10 }))
    map.set(pageNo, job)
  }
  return job
}

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

async function buildLayout(doc: PDFDocumentProxy, pageNo: number): Promise<PageLayout> {
  const page = await doc.getPage(pageNo)
  const vp = page.getViewport({ scale: 1 })
  const tc = await page.getTextContent()
  const W = vp.width
  const H = vp.height

  // 1. Pieces of text with their position on the page.
  interface Frag {
    x: number
    x1: number
    top: number
    bottom: number
    base: number
    size: number
    str: string
    eol: boolean
  }
  const frags: Frag[] = []
  for (const it of tc.items) {
    if (!isTextItem(it)) continue
    if (!it.str.trim()) {
      if (it.hasEOL && frags.length) frags[frags.length - 1].eol = true
      continue
    }
    const tx = pdfjs.Util.transform(vp.transform, it.transform) as number[]
    // Text at an angle (a rotated axis label, a watermark) is not running text.
    if (Math.abs(Math.atan2(tx[1], tx[0])) > 0.2) continue
    const size = Math.hypot(tx[2], tx[3])
    if (size < 1) continue
    const x = tx[4]
    const base = tx[5]
    frags.push({ x, x1: x + it.width, top: base - size * 0.82, bottom: base + size * 0.22, base, size, str: it.str, eol: it.hasEOL })
  }

  // 2. Lines: pieces on the same baseline, running left to right.
  const lines: Line[] = []
  let cur: Line | null = null
  for (const f of frags) {
    const size = cur ? Math.max(cur.size, f.size) : f.size
    const same =
      cur && Math.abs(f.base - cur.base) < size * 0.5 && f.x > cur.x0 - 1 && f.x - cur.x1 < size * 1.5
    if (cur && same) {
      const gap = f.x - cur.x1
      if (gap > cur.size * 0.12 && !cur.text.endsWith(' ') && !f.str.startsWith(' ')) cur.text += ' '
      cur.text += f.str
      cur.x1 = Math.max(cur.x1, f.x1)
      cur.top = Math.min(cur.top, f.top)
      cur.bottom = Math.max(cur.bottom, f.bottom)
      cur.chars += f.str.length
      cur.weighted += f.size * f.str.length
    } else {
      if (cur) lines.push(cur)
      cur = { x0: f.x, x1: f.x1, top: f.top, bottom: f.bottom, base: f.base, size: f.size, text: f.str, chars: f.str.length, weighted: f.size * f.str.length }
    }
    if (f.eol && cur) {
      lines.push(cur)
      cur = null
    }
  }
  if (cur) lines.push(cur)
  for (const l of lines) l.size = l.weighted / Math.max(1, l.chars)

  // 3. The body text size and line spacing of this page.
  const histogram = new Map<number, number>()
  for (const l of lines) {
    const k = Math.round(l.size * 2) / 2
    histogram.set(k, (histogram.get(k) ?? 0) + l.chars)
  }
  const body = [...histogram.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10
  const leads: number[] = []
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1]
    const b = lines[i]
    const d = b.base - a.base
    if (d > 0 && d < a.size * 3 && Math.abs(a.size - body) < 0.6 && Math.abs(b.size - body) < 0.6) leads.push(d)
  }
  const lead = median(leads) || body * 1.2

  // 4. Blocks: lines that follow each other without a gap, a jump or an indent.
  interface Draft {
    lines: Line[]
    minX: number
  }
  const drafts: Draft[] = []
  let d: Draft | null = null
  for (const line of lines) {
    const prev = d?.lines[d.lines.length - 1]
    let split = !d || !prev
    if (d && prev) {
      const step = line.base - prev.base
      const size = Math.max(line.size, prev.size)
      split =
        step > Math.max(lead * 1.32, size * 1.25) || // extra space: a new paragraph
        step < -size * 0.5 || // back up the page: a new column
        line.x0 > prev.x1 + size || // beside the last line: another column
        Math.abs(line.size - prev.size) > Math.min(line.size, prev.size) * 0.15 || // a different size of text
        (line.x0 - prev.x0 > size * 0.9 && line.x0 - d.minX > size * 0.9) || // an indented first line
        prev.x0 - line.x0 > size * 6 // far to the left of the last line
    }
    if (split) {
      d = { lines: [line], minX: line.x0 }
      drafts.push(d)
    } else if (d) {
      d.lines.push(line)
      d.minX = Math.min(d.minX, line.x0)
    }
  }

  // 5. What each block is, and the paragraph numbers.
  const blocks: Block[] = drafts.map((dr) => {
    const text = dr.lines
      .map((l) => l.text.trim())
      .join('\n')
      .replace(/([A-Za-z])-\n([a-z])/g, '$1$2')
      .replace(/\s*\n\s*/g, ' ')
      .trim()
    const x0 = Math.min(...dr.lines.map((l) => l.x0))
    const x1 = Math.max(...dr.lines.map((l) => l.x1))
    const y0 = Math.min(...dr.lines.map((l) => l.top))
    const y1 = Math.max(...dr.lines.map((l) => l.bottom))
    const size = dr.lines.reduce((s, l) => s + l.weighted, 0) / Math.max(1, dr.lines.reduce((s, l) => s + l.chars, 0))
    let role: Block['role'] = 'body'
    const short = dr.lines.length <= 3 && text.length < 120
    if ((y1 < H * 0.075 || y0 > H * 0.925) && text.length < 140) role = 'margin'
    else if (short && !/[.,;:]$/.test(text) && (size >= body * 1.12 || (size >= body * 0.97 && (NUMBERED_HEADING.test(text) || (HEADING_WORDS.test(text) && text.length < 60)))))
      role = 'heading'
    else if (size < body * 0.82) role = 'small'
    // Not paragraphs, so not counted as one: the caption of a table or figure, and the short
    // unpunctuated scraps of a table's cells, a chart's labels or a line of authors.
    else if (/^(table|figure|fig\.|chart|exhibit)\s+[\dIVX]+[.:]/i.test(text)) role = 'small'
    else if (dr.lines.length === 1 && text.length < 60 && x1 - x0 < W * 0.4 && !/[.!?;:,"'”’)\]]$/.test(text)) role = 'small'
    return { x0: x0 / W, y0: y0 / H, x1: x1 / W, y1: y1 / H, size, text, lines: dr.lines.length, role }
  })

  // The paper's title: the largest text in the top half of the first page.
  if (pageNo === 1) {
    const candidates = blocks.filter((b) => b.role !== 'margin' && b.y0 < 0.5 && b.size > body * 1.45)
    const title = candidates.sort((a, b) => b.size - a.size)[0]
    if (title) title.role = 'title'
  }

  let n = 0
  for (const b of blocks) if (b.role === 'body') b.number = ++n
  page.cleanup()
  const boxes = lines.map((l) => ({ x0: l.x0 / W, y0: l.top / H, x1: l.x1 / W, y1: l.bottom / H })).sort((a, b) => a.y0 - b.y0)
  return { page: pageNo, blocks, lines: boxes, body }
}

/** The block at (or nearest to) a point on the page, given as fractions of the page. */
export function blockAt(layout: PageLayout, x: number, y: number): { block: Block; index: number } | null {
  let best: { block: Block; index: number } | null = null
  let bestDist = Infinity
  layout.blocks.forEach((b, index) => {
    if (b.role === 'margin') return
    const dx = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0
    const dy = y < b.y0 ? b.y0 - y : y > b.y1 ? y - b.y1 : 0
    const dist = Math.hypot(dx, dy * 1.4)
    if (dist < bestDist) {
      bestDist = dist
      best = { block: b, index }
    }
  })
  return bestDist < 0.08 ? best : null
}

function cleanHeading(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/^(\d+(\.\d+)*|[IVX]+|[A-H])[.)]?\s+/, (m) => m.trim() + ' ').trim().slice(0, 100)
}

/** The heading of the section a block is in, looking back over earlier pages when needed. */
export async function sectionAt(doc: PDFDocumentProxy, pageNo: number, blockIndex: number): Promise<string | undefined> {
  for (let p = pageNo; p >= 1 && p > pageNo - 40; p--) {
    const layout = await analyzePage(doc, p)
    const upto = p === pageNo ? blockIndex : layout.blocks.length
    for (let i = upto - 1; i >= 0; i--) {
      if (layout.blocks[i].role === 'heading') return cleanHeading(layout.blocks[i].text)
    }
  }
  return undefined
}

/** The paragraph number and section of a passage whose first rectangle is `r`, and the layout of its page. */
export async function locatePassage(doc: PDFDocumentProxy, r: NRect): Promise<{ paragraph?: number; section?: string; block?: Block; layout: PageLayout }> {
  const layout = await analyzePage(doc, r.p)
  const hit = blockAt(layout, r.x + Math.min(r.w, 0.02), r.y + r.h / 2)
  if (!hit) return { layout }
  const section = await sectionAt(doc, r.p, hit.block.role === 'heading' ? hit.index + 1 : hit.index)
  return { paragraph: hit.block.number, section, block: hit.block, layout }
}

// -- printed page numbers --------------------------------------------------------------------

const labelsCache = new WeakMap<PDFDocumentProxy, Promise<string[] | null>>()

/** The PDF's own page labels, when it has any that differ from 1, 2, 3… */
function pageLabels(doc: PDFDocumentProxy): Promise<string[] | null> {
  let job = labelsCache.get(doc)
  if (!job) {
    job = doc
      .getPageLabels()
      .then((labels) => (labels && labels.some((l, i) => l && l !== String(i + 1)) ? labels : null))
      .catch(() => null)
    labelsCache.set(doc, job)
  }
  return job
}

/** Numbers printed in a page's header or footer. */
async function marginNumbers(doc: PDFDocumentProxy, pageNo: number): Promise<number[]> {
  if (pageNo < 1 || pageNo > doc.numPages) return []
  const layout = await analyzePage(doc, pageNo)
  const found = new Set<number>()
  for (const b of layout.blocks) {
    if (b.role !== 'margin') continue
    for (const m of b.text.matchAll(/(?:^|[\s|–—-])(\d{1,4})(?=$|[\s|–—-])/g)) {
      const n = Number(m[1])
      if (n > 0 && n < 5000) found.add(n)
    }
  }
  return [...found]
}

/**
 * The page number printed on a page, when it differs from the page's place in
 * the PDF: a journal article's pages often run 215, 216, 217… while the PDF's
 * run 1, 2, 3. Taken from the PDF's page labels, or from a number in the
 * header or footer that the next or previous page continues.
 */
export async function printedPage(doc: PDFDocumentProxy, pageNo: number): Promise<string | undefined> {
  const labels = await pageLabels(doc)
  const label = labels?.[pageNo - 1]?.trim()
  if (label) return label !== String(pageNo) ? label : undefined
  const here = await marginNumbers(doc, pageNo)
  if (!here.length) return undefined
  for (const [other, step] of [
    [pageNo - 1, 1],
    [pageNo + 1, -1],
  ] as const) {
    const there = await marginNumbers(doc, other)
    const match = here.find((n) => there.includes(n - step))
    if (match !== undefined) return match !== pageNo ? String(match) : undefined
  }
  return undefined
}

// -- pictures of a page ----------------------------------------------------------------------

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/**
 * The part of a page to show for a passage: its lines across the whole
 * column, with the line before and the line after it for context. The
 * picture is cut in the space between lines, never through one.
 */
export function passageCrop(rects: NRect[], block?: Block, lines: LineBox[] = []): Box {
  const minX = Math.min(...rects.map((r) => r.x))
  const maxX = Math.max(...rects.map((r) => r.x + r.w))
  const minY = Math.min(...rects.map((r) => r.y))
  const maxY = Math.max(...rects.map((r) => r.y + r.h))
  const lineH = median(rects.map((r) => r.h)) || 0.015
  const x0 = clamp(Math.min(minX, block?.x0 ?? minX) - 0.015, 0, 1)
  const x1 = clamp(Math.max(maxX, block?.x1 ?? maxX) + 0.015, 0, 1)
  // The lines of this column, and where the passage's first and last lines are among them.
  const column = lines.filter((l) => l.x1 > x0 && l.x0 < x1 && l.y1 - l.y0 < lineH * 3)
  const mid = (l: LineBox) => (l.y0 + l.y1) / 2
  const first = column.findIndex((l) => mid(l) > minY && mid(l) < maxY)
  let last = -1
  column.forEach((l, i) => {
    if (mid(l) > minY && mid(l) < maxY) last = i
  })
  /** Halfway between two lines, or a little way past the last one. */
  const between = (a: LineBox | undefined, b: LineBox | undefined, fallback: number) => (a && b && b.y0 - a.y1 < lineH * 2.5 ? (a.y1 + b.y0) / 2 : fallback)
  let y0 = minY - lineH * 1.7
  let y1 = maxY + lineH * 1.7
  if (first >= 0) {
    const above = column[first - 1]
    // The line before, when it is close: it belongs to the same passage of text.
    if (above && minY - above.y1 < lineH * 1.8) y0 = between(column[first - 2], above, above.y0 - lineH * 0.45)
    else y0 = between(above, column[first], column[first].y0 - lineH * 0.45)
    const below = column[last + 1]
    if (below && below.y0 - maxY < lineH * 1.8) y1 = between(below, column[last + 2], below.y1 + lineH * 0.45)
    else y1 = between(column[last], below, column[last].y1 + lineH * 0.45)
  }
  y0 = clamp(Math.min(y0, minY - lineH * 0.3), 0, 1)
  y1 = clamp(Math.max(y1, maxY + lineH * 0.3), 0, 1)
  return { x: x0, y: y0, w: Math.max(0.02, x1 - x0), h: Math.max(0.02, y1 - y0) }
}

/**
 * Draws `crop` of a page as a PNG, with `marks` painted over it in `color` the
 * way a highlighter pen would. `scale` 2.5 is 180 dots per inch.
 */
export async function renderRegion(doc: PDFDocumentProxy, pageNo: number, crop: Box, marks: Box[] = [], color = '', scale = 2.5): Promise<Uint8Array> {
  const page = await doc.getPage(pageNo)
  const vp = page.getViewport({ scale })
  const width = Math.max(1, Math.round(crop.w * vp.width))
  const height = Math.max(1, Math.round(crop.h * vp.height))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  await page.render({
    canvas,
    canvasContext: ctx,
    viewport: vp,
    transform: [1, 0, 0, 1, -crop.x * vp.width, -crop.y * vp.height],
    background: '#ffffff',
  }).promise
  if (marks.length && color) {
    ctx.save()
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = color
    for (const m of marks) ctx.fillRect((m.x - crop.x) * vp.width, (m.y - crop.y) * vp.height, m.w * vp.width, m.h * vp.height)
    ctx.restore()
  }
  page.cleanup()
  return canvasToPng(canvas)
}

/** The text inside an area of a page, for an area snapshot of a table or figure. */
export async function textInArea(doc: PDFDocumentProxy, pageNo: number, box: Box): Promise<string> {
  const page = await doc.getPage(pageNo)
  const vp = page.getViewport({ scale: 1 })
  const tc = await page.getTextContent()
  let out = ''
  for (const it of tc.items) {
    if (!isTextItem(it) || !it.str) continue
    const tx = pdfjs.Util.transform(vp.transform, it.transform) as number[]
    const size = Math.hypot(tx[2], tx[3])
    const cx = (tx[4] + it.width / 2) / vp.width
    const cy = (tx[5] - size * 0.3) / vp.height
    if (cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h) {
      out += it.str
      out += it.hasEOL ? '\n' : ''
    }
  }
  return out.trim()
}

// -- details of a paper ------------------------------------------------------------------------

export const DOI_PATTERN = /\b(10\.\d{4,9}\/[^\s"<>{}]+)/i

function badTitle(t: string): boolean {
  return (
    t.length < 4 ||
    /^(microsoft\s+word|untitled|document\d*|slide\s*\d+|title|paper|article|manuscript|pdf)\b/i.test(t) ||
    /\.(docx?|pdf|tex|dvi|indd|qxd|rtf|odt)$/i.test(t) ||
    !/[a-z]{3}/i.test(t)
  )
}

function authorsFromInfo(raw: unknown) {
  if (Array.isArray(raw)) return raw.flatMap((r) => parseAuthors(String(r)))
  const text = String(raw ?? '').trim()
  if (!text || /^(user|admin|author|unknown|owner)$/i.test(text)) return []
  if (text.includes(';')) return parseAuthors(text)
  const parts = text.split(/,\s*|\s+and\s+|\s*&\s*/).filter(Boolean)
  if (parts.length > 1 && parts.every((p) => p.trim().split(/\s+/).length >= 2)) return parseAuthors(parts.join(';'))
  return parseAuthors(text)
}

/**
 * What can be learnt about a paper from the file itself: its title and authors
 * from the document properties or the first page, its DOI and year.
 */
export async function detectDetails(doc: PDFDocumentProxy): Promise<SourceMeta> {
  const meta: SourceMeta = { kind: 'article' }
  let info: Record<string, unknown> = {}
  let xmp: { get: (k: string) => unknown } | null = null
  try {
    const md = await doc.getMetadata()
    info = (md.info ?? {}) as Record<string, unknown>
    xmp = (md.metadata as unknown as { get: (k: string) => unknown }) ?? null
  } catch {
    /* no document properties */
  }
  const fromXmp = (k: string) => {
    try {
      return xmp?.get(k) ?? null
    } catch {
      return null
    }
  }

  let title = String(fromXmp('dc:title') ?? info.Title ?? '').replace(/\s+/g, ' ').trim()
  if (badTitle(title)) title = ''
  if (!title) {
    const first = await analyzePage(doc, 1)
    const t = first.blocks.find((b) => b.role === 'title')
    if (t && t.text.length > 8 && t.text.length < 300) title = t.text
  }
  if (title) meta.title = title

  const authors = authorsFromInfo(fromXmp('dc:creator') ?? info.Author)
  if (authors.length && authors.length < 40) meta.authors = authors

  const text = (await pageTexts(doc, 2)).join('\n')
  const doiRaw = String(fromXmp('prism:doi') ?? '') || text.match(DOI_PATTERN)?.[1] || ''
  const doi = doiRaw.replace(/[.,;)\]]+$/, '')
  if (doi) meta.doi = doi

  const dated = String(fromXmp('prism:coverDate') ?? fromXmp('prism:publicationDate') ?? '')
  const year =
    dated.match(/(19|20)\d{2}/)?.[0] ||
    text.match(/(?:©|\(c\)|copyright)\s*((?:19|20)\d{2})/i)?.[1] ||
    text.match(/published(?:\s+online)?:?\s*(?:\d{1,2}\s+)?(?:[a-z]+\s+)?(?:\d{1,2},?\s+)?((?:19|20)\d{2})/i)?.[1] ||
    ''
  if (year) meta.year = year
  return meta
}
