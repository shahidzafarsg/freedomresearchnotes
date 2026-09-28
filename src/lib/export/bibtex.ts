/**
 * Export to BibTeX: one entry per source, for LaTeX (FreedomTex among them),
 * Zotero, JabRef and other reference managers. Each entry can carry its notes
 * in the `annote` field, the field BibTeX keeps for annotations: every passage
 * with its page, paragraph and section, and the user's own words.
 */
import type { Entry, Item, SourceKind } from '../../types'
import { citeKey, displayTitle, inTextCitation, locationLabel, quotedText, sectionOf } from '../citation'
import { htmlToText } from '../util'
import type { ExportData, ExportOptions } from './gather'

/** Text with BibTeX's special characters escaped. */
export function bibEscape(text: string): string {
  return text
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([{}&%$#_])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Addresses keep their characters; only braces would break the field. */
const bibUrl = (url: string) => url.replace(/[{}]/g, '').trim()

function entryType(kind: SourceKind | undefined, item: Item): string {
  switch (kind ?? (item.type === 'web' ? 'webpage' : 'article')) {
    case 'article':
      return 'article'
    case 'book':
      return 'book'
    case 'chapter':
      return 'incollection'
    case 'conference':
      return 'inproceedings'
    case 'report':
      return 'techreport'
    case 'thesis':
      return 'phdthesis'
    default:
      return 'misc'
  }
}

function noteLine(item: Item, entry: Entry, options: ExportOptions): string {
  const place = [locationLabel(entry), sectionOf(entry)].filter(Boolean).join('; ')
  const parts: string[] = []
  if (place) parts.push(`[${entry.kind === 'area' ? `Snapshot: ${place}` : place}]`)
  const quote = quotedText(entry)
  if (quote) parts.push(`"${quote}" ${inTextCitation(item, entry)}.`)
  if (options.comments) {
    const own = htmlToText(entry.comment).replace(/\s*\n\s*/g, ' ')
    if (own) parts.push(quote ? `Note: ${own}` : own)
  }
  if (options.tags && entry.tags.length) parts.push(`Tags: ${entry.tags.join(', ')}.`)
  return bibEscape(parts.join(' '))
}

export function buildBibtex(data: ExportData, options: ExportOptions): string {
  const taken = new Set<string>()
  const exported = new Date().toISOString().slice(0, 10)
  const out: string[] = [
    `% ${data.title}: references${options.bibNotes ? ' with research notes' : ''}`,
    `% Exported from FreedomResearchNotes (https://freedomsoft.uk) on ${exported}.`,
    '% Notes are in each entry\'s annote field.',
    '',
  ]
  for (const src of data.sources) {
    const item = src.item
    const m = item.meta ?? {}
    // A note page is a source only when it describes one, such as a printed book.
    if (item.type === 'note' && !m.title) continue
    const type = entryType(m.kind, item)
    const fields: [string, string][] = []
    if (m.authors?.length) fields.push(['author', m.authors.map((a) => bibEscape(a.given ? `${a.family}, ${a.given}` : a.family)).join(' and ')])
    fields.push(['title', `{${bibEscape(displayTitle(item))}}`])
    if (m.publication) {
      if (type === 'article') fields.push(['journal', bibEscape(m.publication)])
      else if (type === 'incollection' || type === 'inproceedings') fields.push(['booktitle', bibEscape(m.publication)])
      else fields.push(['howpublished', bibEscape(m.publication)])
    }
    if (m.year) fields.push(['year', bibEscape(m.year)])
    if (m.volume) fields.push(['volume', bibEscape(m.volume)])
    if (m.issue) fields.push(['number', bibEscape(m.issue)])
    if (m.pages) fields.push(['pages', bibEscape(m.pages).replace(/\s*[-–—]+\s*/g, '--')])
    if (m.publisher) {
      const field = type === 'techreport' ? 'institution' : type === 'phdthesis' ? 'school' : 'publisher'
      fields.push([field, bibEscape(m.publisher)])
    }
    if (m.doi) fields.push(['doi', bibUrl(m.doi)])
    if (m.url) fields.push(['url', bibUrl(m.url)])
    if (m.accessed) fields.push(['urldate', m.accessed.slice(0, 10)])
    if (item.file) fields.push(['file', bibUrl(item.file)])
    const tags = [...new Set(src.entries.flatMap((e) => e.tags))]
    if (options.tags && tags.length) fields.push(['keywords', bibEscape(tags.join(', '))])
    if (options.bibNotes) {
      const lines = src.entries.map((e) => noteLine(item, e, options)).filter(Boolean)
      if (src.page) {
        const page = bibEscape(htmlToText(src.page))
        if (page) lines.unshift(page)
      }
      if (lines.length) fields.push(['annote', lines.join('\n    ')])
    }
    const width = Math.max(...fields.map(([k]) => k.length))
    out.push(`@${type}{${citeKey(item, taken)},\n${fields.map(([k, v]) => `  ${k.padEnd(width)} = {${v}}`).join(',\n')}\n}\n`)
  }
  return out.join('\n')
}
