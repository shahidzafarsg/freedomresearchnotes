/**
 * One search for the whole project: the sources' names and details, every
 * note, and the full text of every PDF and web page.
 *
 * The text of a document is read once, in the background after a project
 * opens, and kept in the app's cache under the file's SHA-1, so it is read
 * again only when the file itself changes.
 */
import type { Entry, Item } from '../types'
import { call } from './api'
import { type PDFDocumentProxy, closePdf, openPdf, pageTexts, printedPage } from './pdf'
import { decodeHtml } from './html'
import { fold, htmlToText } from './util'
import { displayTitle, locationLabel } from './citation'
import { getProject, isTrashed } from '../store/project'
import { useUi } from '../store/ui'

interface DocText {
  /** 2: with the page numbers printed on the pages. */
  v: 2
  sha1: string
  pages: string[]
  /** The page number printed on each page, where it differs from the PDF's own. */
  labels?: (string | null)[]
}

/** The text of every page of a PDF, and the page numbers printed on them. */
export async function readPdfText(doc: PDFDocumentProxy): Promise<{ pages: string[]; labels: (string | null)[] }> {
  const pages = await pageTexts(doc)
  const labels: (string | null)[] = []
  for (let p = 1; p <= doc.numPages; p++) labels.push((await printedPage(doc, p).catch(() => undefined)) ?? null)
  return { pages, labels }
}

const texts = new Map<string, DocText>()
let running: Promise<void> | null = null
let generation = 0

const indexable = (item: Item) =>
  !!item.file && !!item.sha1 && (item.type === 'pdf' || item.type === 'html' || (item.type === 'web' && item.file.endsWith('.pdf')))

async function extract(item: Item): Promise<{ pages: string[]; labels?: (string | null)[] }> {
  const bytes = await call<Uint8Array>('project:readFile', item.file)
  if (item.type === 'html') {
    const doc = new DOMParser().parseFromString(decodeHtml(bytes), 'text/html')
    doc.querySelectorAll('script, style, noscript, template').forEach((el) => el.remove())
    return { pages: [(doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim()] }
  }
  const pdf = await openPdf(bytes)
  try {
    return await readPdfText(pdf)
  } finally {
    closePdf(pdf)
  }
}

/** The text of one source, from memory, the cache or the file. */
export async function textOf(item: Item): Promise<DocText | null> {
  if (!indexable(item)) return null
  const known = texts.get(item.id)
  if (known && known.sha1 === item.sha1) return known
  let cached: DocText | null = null
  try {
    cached = await call<DocText | null>('cache:get', item.sha1)
  } catch {
    cached = null
  }
  // Text cached by an earlier version, without the printed page numbers, is read again.
  if (!cached || cached.v !== 2 || !Array.isArray(cached.pages)) {
    cached = { v: 2, sha1: item.sha1!, ...(await extract(item)) }
    call('cache:set', item.sha1, cached).catch(() => {})
  }
  texts.set(item.id, cached)
  return cached
}

/** Stores text already read elsewhere (when a PDF is imported and opened for its details). */
export function rememberText(item: Item, text: { pages: string[]; labels?: (string | null)[] }) {
  if (!item.sha1) return
  const value: DocText = { v: 2, sha1: item.sha1, ...text }
  texts.set(item.id, value)
  call('cache:set', item.sha1, value).catch(() => {})
}

/** Reads the text of every source not read yet, one at a time. */
export function startIndexing() {
  const gen = ++generation
  const run = async () => {
    const items = (getProject().manifest?.items ?? []).filter((i) => indexable(i) && texts.get(i.id)?.sha1 !== i.sha1)
    if (!items.length) {
      useUi.setState({ indexing: null })
      return
    }
    let done = 0
    useUi.setState({ indexing: { done, total: items.length } })
    for (const item of items) {
      if (gen !== generation) return
      try {
        await textOf(item)
      } catch {
        /* a damaged file is simply not searchable */
      }
      done++
      useUi.setState({ indexing: done < items.length ? { done, total: items.length } : null })
      // Let the interface breathe between documents.
      await new Promise((r) => setTimeout(r, 30))
    }
  }
  running = (running ?? Promise.resolve()).then(run, run)
}

export function forgetTexts() {
  generation++
  texts.clear()
  useUi.setState({ indexing: null })
}

// -- searching ------------------------------------------------------------------------------------

export interface NoteHit {
  item: Item
  entry: Entry
  snippet: Snippet
}

export interface PageHit {
  page: number
  /** The page number printed on the page, when it differs. */
  label?: string
  snippet: Snippet
}

export interface DocHit {
  item: Item
  hits: PageHit[]
  total: number
}

/** A piece of text with the matching part marked. */
export interface Snippet {
  before: string
  match: string
  after: string
}

export interface Results {
  query: string
  items: Item[]
  notes: NoteHit[]
  docs: DocHit[]
}

/** The words of a query; a phrase in quotes counts as one. */
export function terms(query: string): string[] {
  const out: string[] = []
  const re = /"([^"]+)"|(\S+)/g
  let m
  while ((m = re.exec(query))) out.push(fold((m[1] ?? m[2]).trim()))
  return out.filter(Boolean)
}

function snippet(text: string, foldedText: string, term: string, radius = 70): Snippet {
  // Folding keeps positions for nearly all text; where it does not, fall back to case alone.
  const i = foldedText.length === text.length ? foldedText.indexOf(term) : text.toLowerCase().indexOf(term)
  if (i < 0) return { before: text.slice(0, radius * 2), match: '', after: '' }
  const start = Math.max(0, i - radius)
  const end = Math.min(text.length, i + term.length + radius)
  return {
    before: (start > 0 ? '…' : '') + text.slice(start, i).replace(/\s+/g, ' ').trimStart(),
    match: text.slice(i, i + term.length),
    after: text.slice(i + term.length, end).replace(/\s+/g, ' ') + (end < text.length ? '…' : ''),
  }
}

/**
 * Searches the project. `scope` limits it to one source. Every word must
 * appear (in a note, or on a page) for a match; case and accents are ignored.
 */
export function search(query: string, scope: string | null = null, limit = 60): Results {
  const words = terms(query)
  const empty: Results = { query, items: [], notes: [], docs: [] }
  const { manifest, notes } = getProject()
  if (!manifest || !words.length) return empty
  const live = manifest.items.filter((i) => !isTrashed(manifest.items, i) && (!scope || i.id === scope))
  const matchesAll = (folded: string) => words.every((w) => folded.includes(w))

  const items = scope
    ? []
    : live
        .filter((i) => {
          const m = i.meta ?? {}
          const hay = fold([i.name, m.title, m.publication, m.doi, m.year, ...(m.authors ?? []).map((a) => `${a.given} ${a.family}`)].join(' '))
          return matchesAll(hay)
        })
        .slice(0, 8)

  const noteHits: NoteHit[] = []
  for (const item of live) {
    const doc = notes[item.id]
    if (!doc) continue
    for (const entry of doc.entries) {
      // A snapshot's text is searched, but its note is what is shown.
      const parts = [entry.quote ?? '', htmlToText(entry.comment), entry.tags.join(' '), locationLabel(entry)]
      const text = (entry.kind === 'area' ? [parts[1], parts[2], parts[3], parts[0]] : parts).filter(Boolean).join('  ')
      const folded = fold(text)
      if (!matchesAll(folded)) continue
      noteHits.push({ item, entry, snippet: snippet(text, folded, words[0]) })
      if (noteHits.length >= limit) break
    }
    if (item.type === 'note' && doc.page) {
      const text = htmlToText(doc.page)
      const folded = fold(text)
      if (matchesAll(folded)) noteHits.push({ item, entry: pageEntry(item), snippet: snippet(text, folded, words[0]) })
    }
    if (noteHits.length >= limit) break
  }

  const docs: DocHit[] = []
  let budget = limit
  for (const item of live) {
    const t = texts.get(item.id)
    if (!t || t.sha1 !== item.sha1) continue
    const hits: PageHit[] = []
    let total = 0
    t.pages.forEach((page, i) => {
      const folded = fold(page)
      if (!matchesAll(folded)) return
      total++
      if (hits.length < 4 && budget > 0) {
        hits.push({ page: i + 1, label: t.labels?.[i] ?? undefined, snippet: snippet(page, folded, words[0]) })
        budget--
      }
    })
    if (total) docs.push({ item, hits, total })
  }
  docs.sort((a, b) => b.total - a.total)
  return { query, items, notes: noteHits, docs }
}

/** A stand-in entry for the text of a note page itself. */
function pageEntry(item: Item): Entry {
  return { id: `page:${item.id}`, kind: 'note', comment: '', color: 'yellow', highlight: false, listed: false, tags: [], created: '', modified: '', quote: displayTitle(item) }
}
