/**
 * Web pages: reading a saved page safely, the details it carries about
 * itself, and finding a passage in it again.
 */
import type { HtmlAnchor, SourceMeta } from '../types'
import { parseAuthors } from './citation'
import { DOI_PATTERN } from './pdf'

/** Decodes a saved page in the character set it declares. */
export function decodeHtml(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 4096))
  const label = head.match(/<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i)?.[1]?.toLowerCase() ?? 'utf-8'
  try {
    return new TextDecoder(label).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/**
 * A saved page, made safe to show: no scripts, no frames, no plug-ins and no
 * event handlers, with its relative links pointing into its folder in the
 * project. The page is shown in a sandboxed frame as well, so this is the
 * second of two locks.
 */
export function sanitizeHtml(html: string, baseHref: string, extraCss: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, iframe, frame, frameset, object, embed, applet, base, portal, meta[http-equiv]').forEach((el) => el.remove())
  doc.querySelectorAll('link').forEach((link) => {
    if (!/\b(stylesheet|icon)\b/i.test(link.getAttribute('rel') ?? '')) link.remove()
  })
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on') || name === 'srcdoc') el.removeAttribute(attr.name)
      else if (/^(href|src|action|formaction|xlink:href|data)$/.test(name) && /^\s*(javascript|vbscript):/i.test(attr.value)) el.removeAttribute(attr.name)
    }
  }
  const head = doc.head ?? doc.documentElement.insertBefore(doc.createElement('head'), doc.body)
  const base = doc.createElement('base')
  base.href = baseHref
  head.prepend(base)
  // Only the copy in the project is shown: nothing is fetched from the internet, which keeps
  // the page as it was saved and tells no website that it is being read.
  const csp = doc.createElement('meta')
  csp.httpEquiv = 'Content-Security-Policy'
  csp.content =
    "default-src frnfile: data: blob:; style-src frnfile: data: 'unsafe-inline'; img-src frnfile: data: blob:; font-src frnfile: data:; media-src frnfile: data: blob:; script-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; connect-src 'none'"
  head.prepend(csp)
  const style = doc.createElement('style')
  style.textContent = extraCss
  head.append(style)
  return `<!doctype html>\n${doc.documentElement.outerHTML}`
}

/**
 * What a page says about itself: journal sites add `citation_*` details for
 * reference managers, news sites add Open Graph details, and a browser notes
 * where a page was saved from.
 */
export function htmlDetails(html: string): SourceMeta {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const one = (name: string) =>
    doc.querySelector(`meta[name="${name}" i], meta[property="${name}" i]`)?.getAttribute('content')?.trim() || ''
  const all = (name: string) =>
    Array.from(doc.querySelectorAll(`meta[name="${name}" i]`))
      .map((m) => m.getAttribute('content')?.trim() ?? '')
      .filter(Boolean)
  const meta: SourceMeta = {}
  const journal = one('citation_journal_title')
  meta.kind = journal ? 'article' : one('citation_conference_title') ? 'conference' : 'webpage'
  const title = one('citation_title') || one('dc.title') || one('og:title') || doc.title.trim()
  if (title) meta.title = title.replace(/\s+/g, ' ')
  const authors = all('citation_author')
  if (authors.length) meta.authors = authors.flatMap((a) => parseAuthors(a))
  else if (one('author') && !/^(admin|staff|editor|unknown)$/i.test(one('author'))) meta.authors = parseAuthors(one('author'))
  const date = one('citation_publication_date') || one('citation_date') || one('article:published_time') || one('dc.date') || one('date')
  const year = date.match(/(19|20)\d{2}/)?.[0]
  if (year) meta.year = year
  const publication = journal || one('citation_conference_title') || one('og:site_name')
  if (publication) meta.publication = publication
  const doi = (one('citation_doi') || one('dc.identifier')).match(DOI_PATTERN)?.[1]
  if (doi) meta.doi = doi
  if (one('citation_volume')) meta.volume = one('citation_volume')
  if (one('citation_issue')) meta.issue = one('citation_issue')
  const first = one('citation_firstpage')
  const last = one('citation_lastpage')
  if (first) meta.pages = last ? `${first}–${last}` : first
  const publisher = one('citation_publisher') || one('dc.publisher')
  if (publisher) meta.publisher = publisher
  const saved = html.match(/<!--\s*saved from url=\(\d+\)(\S+?)\s*-->/i)?.[1]
  const url = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || one('og:url') || one('citation_abstract_html_url') || saved || ''
  if (/^https?:\/\//i.test(url)) meta.url = url
  return meta
}

// -- finding passages in a page -------------------------------------------------------------------

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'HEAD'])

/** The text nodes of a page, in reading order. */
export function textNodes(root: Node): Text[] {
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement && SKIP.has(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  })
  const out: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text)
  return out
}

/** Where a range starts and ends, counted in characters of the page's text. */
export function rangeOffsets(root: Node, range: Range): { start: number; end: number } | null {
  let pos = 0
  let start = -1
  let end = -1
  for (const node of textNodes(root)) {
    const len = node.data.length
    if (start < 0 && node === range.startContainer) start = pos + range.startOffset
    if (node === range.endContainer) {
      end = pos + range.endOffset
      break
    }
    // A range can start or end on an element rather than on text.
    if (start < 0 && range.comparePoint(node, 0) === 0 && range.intersectsNode(node)) start = pos
    pos += len
  }
  if (start < 0) return null
  if (end < 0) end = pos
  return end > start ? { start, end } : null
}

/** A range covering characters `start` to `end` of the page's text. */
export function offsetsToRange(root: Node, start: number, end: number): Range | null {
  const doc = root.ownerDocument ?? (root as Document)
  const range = doc.createRange()
  let pos = 0
  let started = false
  for (const node of textNodes(root)) {
    const len = node.data.length
    if (!started && start < pos + len) {
      range.setStart(node, Math.max(0, start - pos))
      started = true
    }
    if (started && end <= pos + len) {
      range.setEnd(node, Math.max(0, end - pos))
      return range
    }
    pos += len
  }
  return null
}

export function fullText(root: Node): string {
  return textNodes(root)
    .map((n) => n.data)
    .join('')
}

const PARAGRAPH = 'p, li, dd, dt, pre, figcaption, blockquote, td, th, h1, h2, h3, h4, h5, h6'
const HEADING = /^H[1-6]$/

/** The paragraphs of a page: the innermost paragraph-like elements that have text. */
export function paragraphs(doc: Document): Element[] {
  return Array.from(doc.body.querySelectorAll(PARAGRAPH)).filter(
    (el) => !HEADING.test(el.tagName) && !el.querySelector(PARAGRAPH) && (el.textContent ?? '').trim().length > 0,
  )
}

/** The paragraph number and section heading of the node a passage starts in. */
export function placeOf(doc: Document, node: Node): { paragraph?: number; section?: string } {
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
  if (!el) return {}
  const paras = paragraphs(doc)
  let paragraph: number | undefined
  const block = el.closest(PARAGRAPH)
  if (block) {
    const inner = paras.includes(block) ? block : paras.find((p) => block.contains(p) || p.contains(el))
    const i = inner ? paras.indexOf(inner) : -1
    if (i >= 0) paragraph = i + 1
  }
  let section: string | undefined
  const headings = Array.from(doc.body.querySelectorAll('h1, h2, h3, h4, h5, h6'))
  for (const h of headings) {
    if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING || h.contains(el)) {
      const text = (h.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (text) section = text.slice(0, 100)
    }
  }
  return { paragraph, section }
}

/** An anchor for a selected range: its offsets, its text and the text around it. */
export function anchorFromRange(doc: Document, range: Range): HtmlAnchor | null {
  const offsets = rangeOffsets(doc.body, range)
  if (!offsets) return null
  const text = fullText(doc.body)
  const exact = text.slice(offsets.start, offsets.end)
  if (!exact.trim()) return null
  return {
    type: 'html',
    start: offsets.start,
    end: offsets.end,
    exact,
    prefix: text.slice(Math.max(0, offsets.start - 32), offsets.start),
    suffix: text.slice(offsets.end, offsets.end + 32),
    ...placeOf(doc, range.startContainer),
  }
}

/** Finds an anchored passage again, by its offsets or, if the page has changed, by its text. */
export function rangeForAnchor(doc: Document, anchor: HtmlAnchor): Range | null {
  const text = fullText(doc.body)
  if (text.slice(anchor.start, anchor.end) === anchor.exact) return offsetsToRange(doc.body, anchor.start, anchor.end)
  let best = -1
  for (let i = text.indexOf(anchor.exact); i >= 0; i = text.indexOf(anchor.exact, i + 1)) {
    if (best < 0 || Math.abs(i - anchor.start) < Math.abs(best - anchor.start)) best = i
  }
  return best >= 0 ? offsetsToRange(doc.body, best, best + anchor.exact.length) : null
}

const NO_WRAP = new Set(['TABLE', 'TBODY', 'THEAD', 'TFOOT', 'TR', 'UL', 'OL', 'DL', 'SELECT', 'OPTGROUP', 'COLGROUP', 'HTML', 'HEAD'])

/** Wraps the text of a range in <mark> elements, one per text node, and returns them. */
export function wrapRange(range: Range, make: () => HTMLElement): HTMLElement[] {
  const root = range.commonAncestorContainer
  const nodes = (root.nodeType === Node.TEXT_NODE ? [root as Text] : textNodes(root)).filter((n) => range.intersectsNode(n))
  const marks: HTMLElement[] = []
  for (let node of nodes) {
    if (!node.parentElement || NO_WRAP.has(node.parentElement.tagName)) continue
    let start = node === range.startContainer ? range.startOffset : 0
    let end = node === range.endContainer ? range.endOffset : node.data.length
    if (end <= start) continue
    if (!node.data.slice(start, end).trim()) continue
    if (start > 0) {
      node = node.splitText(start)
      end -= start
      start = 0
    }
    if (end < node.data.length) node.splitText(end)
    const mark = make()
    node.parentNode!.insertBefore(mark, node)
    mark.appendChild(node)
    marks.push(mark)
  }
  return marks
}

export function unwrapMarks(doc: Document, selector: string) {
  doc.querySelectorAll(selector).forEach((m) => m.replaceWith(...Array.from(m.childNodes)))
  doc.body.normalize()
}
