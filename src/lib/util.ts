/** Small helpers used throughout the interface. */

export function newId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export const nowIso = () => new Date().toISOString()

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** Plain text of an HTML fragment, with block boundaries as line breaks. */
export function htmlToText(html: string | undefined): string {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out.push(node.textContent ?? '')
      return
    }
    if (!(node instanceof HTMLElement)) return
    const block = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|TR)$/.test(node.tagName)
    if (node.tagName === 'BR') out.push('\n')
    if (node.tagName === 'LI') out.push('• ')
    node.childNodes.forEach(walk)
    if (block) out.push('\n')
  }
  doc.body.childNodes.forEach(walk)
  return out
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const RICH_TAGS = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'CODE', 'PRE', 'MARK', 'SUB', 'SUP', 'A', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4'])
const RICH_BLOCKS = new Set(['DIV', 'SECTION', 'ARTICLE', 'TABLE', 'TR', 'FIGURE', 'FIGCAPTION'])

/**
 * HTML from elsewhere (a Zotero note, an older file) reduced to the plain
 * formatting the notes editor knows: paragraphs, emphasis, lists, quotes,
 * headings and web links. Scripts, styles, pictures and attributes go.
 */
export function cleanRichHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent ?? '')
    if (!(node instanceof HTMLElement)) return ''
    if (/^(SCRIPT|STYLE|TEMPLATE|IMG|SVG|IFRAME|OBJECT)$/.test(node.tagName)) return ''
    const inner = Array.from(node.childNodes).map(walk).join('')
    if (RICH_BLOCKS.has(node.tagName)) {
      // A wrapper around paragraphs stays out of the way; loose text in it becomes one.
      return /<(p|ul|ol|blockquote|h[1-4]|pre)\b/.test(inner) || !inner.trim() ? inner : `<p>${inner}</p>`
    }
    if (!RICH_TAGS.has(node.tagName)) return inner
    const tag = node.tagName.toLowerCase()
    if (tag === 'br') return '<br>'
    if (tag === 'a') {
      const href = node.getAttribute('href') ?? ''
      return /^(https?|mailto):/i.test(href) ? `<a href="${escapeHtml(href)}">${inner}</a>` : inner
    }
    return `<${tag}>${inner}</${tag}>`
  }
  return Array.from(doc.body.childNodes).map(walk).join('').trim()
}

/** Whether an HTML fragment from the rich editor has any words in it. */
export function isEmptyHtml(html: string | undefined): boolean {
  return !htmlToText(html).trim()
}

/** Plain text as the editor's HTML: one paragraph per line. */
export function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/**
 * Text taken from a PDF comes with the PDF's line breaks, and words split by a
 * hyphen at the end of a line. This puts it back into running text.
 */
export function cleanQuote(text: string, dehyphenate = true): string {
  let t = text.replace(/\r\n?/g, '\n').replace(/­/g, '').replace(/[​﻿]/g, '')
  if (dehyphenate) t = t.replace(/([A-Za-zÀ-ɏ])-\n\s*([a-zß-ɏ])/g, '$1$2')
  t = t
    .replace(/\s*\n\s*/g, ' ')
    .replace(/[ \t ]{2,}/g, ' ')
    .replace(/\s+([,.;:!?)\]])/g, '$1')
    .trim()
  return t
}

export function formatDate(iso: string | undefined, withTime = false): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return withTime
    ? d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatBytes(n: number | undefined): string {
  if (!n) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined
  let last: A | null = null
  const d = (...args: A) => {
    last = args
    clearTimeout(t)
    t = setTimeout(() => {
      last = null
      fn(...args)
    }, ms)
  }
  d.cancel = () => {
    clearTimeout(t)
    last = null
  }
  /** Runs a call that is still waiting, now. */
  d.flush = () => {
    if (!last) return
    clearTimeout(t)
    const args = last
    last = null
    fn(...args)
  }
  return d
}

/** Letters without accents, lower case: for searching. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  return String(err)
}

/** The width and height of a PNG, read from its header. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

export async function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The picture could not be made.')
  return new Uint8Array(await blob.arrayBuffer())
}

export function copyText(text: string) {
  return navigator.clipboard.writeText(text)
}

/** Copies rich text with a plain-text fallback, so a quote pastes well into Word and into a text box. */
export async function copyRich(html: string, text: string) {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      }),
    ])
  } catch {
    await navigator.clipboard.writeText(text)
  }
}
