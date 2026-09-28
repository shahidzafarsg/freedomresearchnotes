/**
 * Citations: who wrote a source, where a passage is in it, and the reference
 * to it in APA 7th edition style, as used in exports and "Copy with Citation".
 */
import type { Author, Entry, Item, SourceKind, SourceMeta } from '../types'
import { fold } from './util'

export const KIND_LABELS: Record<SourceKind, string> = {
  article: 'Journal article',
  book: 'Book',
  chapter: 'Book chapter',
  conference: 'Conference paper',
  report: 'Report',
  thesis: 'Thesis',
  webpage: 'Web page',
  preprint: 'Preprint',
  dataset: 'Dataset',
  other: 'Other',
}

// -- authors ---------------------------------------------------------------------------------

/**
 * Authors from text: one per line or separated by semicolons, each either
 * "Family, Given" or "Given Family". "Smith, J. and Jones, K." works too.
 */
export function parseAuthors(text: string): Author[] {
  const parts = text
    .split(/\n|;|\s+and\s+|\s*&\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)
  return parts.map((p) => {
    if (p.includes(',')) {
      const [family, ...rest] = p.split(',')
      return { family: family.trim(), given: rest.join(',').trim() }
    }
    const words = p.split(/\s+/)
    if (words.length === 1) return { family: words[0], given: '' }
    // "Ludwig van Beethoven": particles stay with the family name.
    let i = words.length - 1
    while (i > 1 && /^(van|von|der|den|de|del|della|di|da|du|la|le|ter|ten|bin|binti|al|el)$/i.test(words[i - 1])) i--
    return { family: words.slice(i).join(' '), given: words.slice(0, i).join(' ') }
  })
}

export function authorsToText(authors: Author[] | undefined): string {
  return (authors ?? []).map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join('\n')
}

/** "John Ronald" becomes "J. R."; "Jean-Paul" becomes "J.-P.". */
export function initials(given: string): string {
  return given
    .split(/\s+/)
    .filter(Boolean)
    .map((word) =>
      word
        .split('-')
        .map((part) => (/^[A-Z]\.?$/i.test(part) ? `${part[0].toUpperCase()}.` : part ? `${part[0].toUpperCase()}.` : ''))
        .join('-'),
    )
    .join(' ')
}

function apaName(a: Author): string {
  const i = initials(a.given)
  return i ? `${a.family}, ${i}` : a.family
}

/** The author list of an APA reference. */
export function apaAuthors(authors: Author[]): string {
  const names = authors.filter((a) => a.family).map(apaName)
  if (names.length === 0) return ''
  if (names.length === 1) return names[0]
  if (names.length <= 20) return `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}`
  return `${names.slice(0, 19).join(', ')}, . . . ${names[names.length - 1]}`
}

/** "Smith", "Smith & Jones" or "Smith et al.", for a citation in the text. */
export function citeAuthors(authors: Author[] | undefined): string {
  const fam = (authors ?? []).map((a) => a.family).filter(Boolean)
  if (fam.length === 0) return ''
  if (fam.length === 1) return fam[0]
  if (fam.length === 2) return `${fam[0]} & ${fam[1]}`
  return `${fam[0]} et al.`
}

// -- titles and years -----------------------------------------------------------------------

export function displayTitle(item: Item): string {
  return item.meta?.title?.trim() || item.name
}

export function yearOf(meta: SourceMeta | undefined): string {
  return meta?.year?.trim() || 'n.d.'
}

/** "Smith et al. (2021)", or the source's name when nothing is known about it. */
export function authorYear(item: Item): string {
  const who = citeAuthors(item.meta?.authors)
  if (!who && !item.meta?.year) return displayTitle(item)
  return `${who || displayTitle(item)} (${yearOf(item.meta)})`
}

// -- where a note is -------------------------------------------------------------------------

/**
 * The pages a passage is on, as printed on them when that is known: "p. 217",
 * or "pp. 217–218" when it runs over a page break.
 */
export function pagesOf(entry: Entry): string {
  const a = entry.anchor
  if (!a || a.type !== 'pdf') return ''
  const pages = [...new Set(a.rects.map((r) => r.p))].sort((x, y) => x - y)
  const first = pages[0] ?? a.page
  const last = pages[pages.length - 1] ?? a.page
  const label = a.pageLabel?.trim()
  const shown = (p: number) => {
    if (!label) return String(p)
    const n = Number(label)
    return Number.isInteger(n) ? String(n + (p - a.page)) : p === a.page ? label : String(p)
  }
  return first === last ? `p. ${shown(first)}` : `pp. ${shown(first)}–${shown(last)}`
}

/** "page 3 of the PDF", when the printed page number differs from the PDF's own. */
export function pdfPageNote(entry: Entry): string {
  const a = entry.anchor
  if (a?.type !== 'pdf' || !a.pageLabel || a.pageLabel === String(a.page)) return ''
  return `page ${a.page} of the PDF`
}

/** ", page 217 (page 3 of the PDF)": the page of a picture's caption, as the note's heading gives it. */
export function captionPage(entry: Entry): string {
  const a = entry.anchor
  if (a?.type !== 'pdf') return ''
  const note = pdfPageNote(entry)
  return `, page ${a.pageLabel || a.page}${note ? ` (${note})` : ''}`
}

/**
 * Where a note is in its source, short ("p. 217, para. 3") for citations and
 * the notes, or long ("Page 217 (page 3 of the PDF), paragraph 3") for exports.
 */
export function locationLabel(entry: Entry, long = false): string {
  const a = entry.anchor
  const parts: string[] = []
  if (a?.type === 'pdf') {
    const pages = pagesOf(entry)
    const pdfNote = pdfPageNote(entry)
    parts.push(long ? `${pages.replace(/^pp\. /, 'Pages ').replace(/^p\. /, 'Page ')}${pdfNote ? ` (${pdfNote})` : ''}` : pages)
    if (a.paragraph) parts.push(long ? `paragraph ${a.paragraph}` : `para. ${a.paragraph}`)
  } else if (a?.type === 'html') {
    if (a.paragraph) parts.push(long ? `Paragraph ${a.paragraph}` : `para. ${a.paragraph}`)
  } else if (a?.type === 'image') {
    parts.push(long ? 'Area of the picture' : 'area')
  }
  if (entry.location?.trim()) parts.push(entry.location.trim())
  return parts.join(', ')
}

/**
 * The words a note quotes. The text inside a snapshot is kept so the search
 * can find it, but a picture of a figure or table is not a quotation.
 */
export function quotedText(entry: Entry): string {
  return entry.kind === 'area' ? '' : entry.quote?.trim() ?? ''
}

export function sectionOf(entry: Entry): string {
  const a = entry.anchor
  return a && (a.type === 'pdf' || a.type === 'html') ? a.section?.trim() || '' : ''
}

/** "(Smith & Jones, 2021, p. 5)" */
export function inTextCitation(item: Item, entry?: Entry): string {
  const who = citeAuthors(item.meta?.authors) || `“${shortTitle(displayTitle(item))}”`
  const where = entry ? citeLocation(entry) : ''
  return `(${who}, ${yearOf(item.meta)}${where ? `, ${where}` : ''})`
}

function citeLocation(entry: Entry): string {
  const a = entry.anchor
  if (a?.type === 'pdf') return pagesOf(entry)
  if (a?.type === 'html' && a.paragraph) return `para. ${a.paragraph}`
  return entry.location?.trim() ?? ''
}

function shortTitle(title: string): string {
  const words = title.split(/\s+/)
  return words.length > 4 ? `${words.slice(0, 4).join(' ')}…` : title
}

// -- the reference list ------------------------------------------------------------------------

/** A run of reference text, italic where APA sets it in italics. */
export interface Run {
  text: string
  italic?: boolean
}

const endWith = (s: string, mark = '.') => (/[.?!]$/.test(s.trim()) ? s.trim() : `${s.trim()}${mark}`)

function formatDay(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
}

function doiOrUrl(meta: SourceMeta): string {
  if (meta.doi) return `https://doi.org/${meta.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}`
  return meta.url ?? ''
}

/** An APA 7 reference for a source, as runs of plain and italic text. */
export function apaReference(item: Item): Run[] {
  const meta = item.meta ?? {}
  const title = displayTitle(item)
  const who = apaAuthors(meta.authors ?? [])
  const year = `(${yearOf(meta)}).`
  const runs: Run[] = []
  const push = (text: string, italic = false) => {
    if (text) runs.push({ text, italic })
  }
  const kind: SourceKind = meta.kind ?? (item.type === 'web' ? 'webpage' : 'article')

  // With no author, the title takes the author's place.
  const lead = (italicTitle: boolean) => {
    if (who) {
      push(`${who} ${year} `)
      push(endWith(title), italicTitle)
    } else {
      push(endWith(title), italicTitle)
      push(` ${year}`)
    }
  }

  switch (kind) {
    case 'article':
    case 'preprint': {
      lead(false)
      if (meta.publication) {
        push(' ')
        push(meta.publication + (meta.volume ? ', ' : ''), true)
        if (meta.volume) push(meta.volume, true)
        if (meta.issue) push(`(${meta.issue})`)
        if (meta.pages) push(`, ${meta.pages.replace(/-+/g, '–')}`)
        push('.')
      }
      break
    }
    case 'book':
    case 'report':
    case 'thesis':
    case 'dataset': {
      lead(true)
      if (kind === 'thesis') push(' [Thesis].')
      if (meta.publisher) push(` ${endWith(meta.publisher)}`)
      break
    }
    case 'chapter':
    case 'conference': {
      lead(false)
      if (meta.publication) {
        push(' In ')
        push(meta.publication, true)
        if (meta.pages) push(` (pp. ${meta.pages.replace(/-+/g, '–')})`)
        push('.')
      }
      if (meta.publisher) push(` ${endWith(meta.publisher)}`)
      break
    }
    case 'webpage':
    case 'other':
    default: {
      lead(true)
      if (meta.publication) push(` ${endWith(meta.publication)}`)
      if (meta.accessed && meta.url) push(` Retrieved ${formatDay(meta.accessed)}, from`)
      break
    }
  }
  const link = doiOrUrl(meta)
  if (link) push(` ${link}`)
  return runs
}

export function apaReferenceText(item: Item): string {
  return apaReference(item)
    .map((r) => r.text)
    .join('')
}

/** Sorts sources the way a reference list is sorted: by first author, then year. */
export function referenceSortKey(item: Item): string {
  const first = item.meta?.authors?.[0]?.family || displayTitle(item)
  return `${fold(first)} ${yearOf(item.meta)}`
}

// -- BibTeX keys --------------------------------------------------------------------------------

const STOP = new Set(['a', 'an', 'the', 'on', 'of', 'in', 'for', 'and', 'to', 'with', 'from', 'at', 'by', 'is', 'are'])

/** "smith2021deep", unique among `taken`. */
export function citeKey(item: Item, taken: Set<string>): string {
  const own = item.meta?.citeKey?.trim()
  if (own && !taken.has(own)) {
    taken.add(own)
    return own
  }
  const ascii = (s: string) => fold(s).replace(/[^a-z0-9]/g, '')
  const family = ascii(item.meta?.authors?.[0]?.family ?? '') || 'anon'
  const year = (item.meta?.year ?? '').match(/\d{4}/)?.[0] ?? ''
  const word = displayTitle(item)
    .split(/\s+/)
    .map(ascii)
    .find((w) => w.length > 2 && !STOP.has(w)) ?? ''
  const base = `${family}${year}${word}` || 'source'
  let key = base
  for (let i = 0; taken.has(key); i++) key = `${base}${String.fromCharCode(97 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}`
  taken.add(key)
  return key
}
