/**
 * Export to Markdown: one .md file, with the pictures of each passage's place
 * in a folder beside it, linked by relative paths so the pair can be moved
 * together (and read on GitHub, in Obsidian or in any Markdown editor).
 */
import type { Entry, Item } from '../../types'
import { KIND_LABELS, apaReference, authorsToText, displayTitle, captionPage, inTextCitation, locationLabel, quotedText, referenceSortKey, sectionOf } from '../citation'
import { colorLabel } from '../colors'
import { formatDate } from '../util'
import { type ExportData, type ExportOptions, countNotes, fileLabel } from './gather'

/** Characters that would start Markdown formatting, escaped. */
function md(text: string): string {
  return text.replace(/([\\`*_[\]<>#|])/g, '\\$1')
}

/** A note's HTML as Markdown. */
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const inline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return md((node.textContent ?? '').replace(/\s+/g, ' '))
    if (!(node instanceof HTMLElement)) return ''
    const inner = Array.from(node.childNodes).map(inline).join('')
    switch (node.tagName) {
      case 'STRONG':
      case 'B':
        return inner.trim() ? `**${inner}**` : inner
      case 'EM':
      case 'I':
        return inner.trim() ? `*${inner}*` : inner
      case 'U':
        return `<u>${inner}</u>`
      case 'S':
      case 'DEL':
      case 'STRIKE':
        return `~~${inner}~~`
      case 'CODE':
        return `\`${node.textContent ?? ''}\``
      case 'MARK':
        return `==${inner}==`
      case 'SUB':
        return `<sub>${inner}</sub>`
      case 'SUP':
        return `<sup>${inner}</sup>`
      case 'BR':
        return '  \n'
      case 'A': {
        const href = node.getAttribute('href') ?? ''
        return /^(https?|mailto):/i.test(href) ? `[${inner}](${href})` : inner
      }
      default:
        return inner
    }
  }
  const blocks: string[] = []
  const block = (el: Element, prefix = '', depth = 0) => {
    const tag = el.tagName
    if (tag === 'UL' || tag === 'OL') {
      let n = 1
      el.querySelectorAll(':scope > li').forEach((li) => {
        const own = Array.from(li.childNodes)
          .filter((c) => !(c instanceof HTMLElement && (c.tagName === 'UL' || c.tagName === 'OL')))
          .map((c) => (c instanceof HTMLElement && c.tagName === 'P' ? Array.from(c.childNodes).map(inline).join('') : inline(c)))
          .join(' ')
          .trim()
        blocks.push(`${prefix}${'  '.repeat(depth)}${tag === 'OL' ? `${n++}.` : '-'} ${own}`)
        li.querySelectorAll(':scope > ul, :scope > ol').forEach((sub) => block(sub, prefix, depth + 1))
      })
      blocks.push('')
      return
    }
    if (tag === 'BLOCKQUOTE') {
      Array.from(el.children).forEach((c) => block(c, `${prefix}> `))
      return
    }
    const text = Array.from(el.childNodes).map(inline).join('').trim()
    if (!text) return
    const heading = tag.match(/^H([1-6])$/)
    blocks.push(`${prefix}${heading ? '#### ' : ''}${text}`)
    blocks.push(prefix.trim() ? prefix.trimEnd() : '')
  }
  for (const node of Array.from(doc.body.childNodes)) {
    if (node instanceof HTMLElement) block(node)
    else if (node.textContent?.trim()) blocks.push(md(node.textContent.trim()), '')
  }
  return blocks.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function referenceMarkdown(item: Item): string {
  return apaReference(item)
    .map((r) => (r.italic ? `*${md(r.text.trim())}*${/\s$/.test(r.text) ? ' ' : ''}` : md(r.text)))
    .join('')
}

function detailsMarkdown(item: Item, documentLink: string | null): string {
  const m = item.meta ?? {}
  const rows: [string, string][] = [['Document', documentLink ? `[${md(fileLabel(item))}](${encodeURI(documentLink)})` : `\`${fileLabel(item)}\``]]
  if (m.title) rows.push(['Title', md(m.title)])
  const authors = authorsToText(m.authors).split('\n').filter(Boolean).join('; ')
  if (authors) rows.push(['Authors', md(authors)])
  if (m.year) rows.push(['Year', m.year])
  if (m.kind) rows.push(['Type', KIND_LABELS[m.kind]])
  if (m.publication) rows.push(['Published in', md([m.publication, m.volume && `vol. ${m.volume}`, m.issue && `no. ${m.issue}`, m.pages && `pp. ${m.pages}`].filter(Boolean).join(', '))])
  if (m.publisher) rows.push(['Publisher', md(m.publisher)])
  if (m.doi) rows.push(['DOI', `[${m.doi}](https://doi.org/${m.doi})`])
  if (m.url) rows.push(['Web address', `<${m.url}>`])
  if (m.accessed) rows.push([item.file ? 'Captured' : 'Accessed', formatDate(m.accessed, true)])
  return ['| | |', '| --- | --- |', ...rows.map(([k, v]) => `| **${k}** | ${v.replace(/\|/g, '\\|')} |`)].join('\n')
}

/** The folder that goes beside an exported file with its pictures: "Notes.md" has "Notes_files". */
export function resourcesFolderFor(fileName: string): string {
  return `${fileName.replace(/\.[^.]+$/, '')}_files`
}

/**
 * Where a note's picture goes inside the resources folder. The pictures' names
 * are unique, so they share one folder: long paths are not opened on Windows.
 */
export function imagePath(folder: string, screenshot: string): string {
  return `${folder}/images/${screenshot.slice(screenshot.lastIndexOf('/') + 1)}`
}

/**
 * A copy of a source document for the resources folder, and the link to it.
 * A web page is copied with its whole folder, so its pictures come too.
 */
export function documentCopy(folder: string, item: Item): { copy: { fromProject: string; rel: string }; link: string } | null {
  if (!item.file) return null
  if (item.type === 'html') {
    const dir = item.file.slice(0, item.file.lastIndexOf('/'))
    const name = dir.slice(dir.lastIndexOf('/') + 1)
    return { copy: { fromProject: dir, rel: `${folder}/documents/${name}` }, link: `${folder}/documents/${name}/${fileLabel(item)}` }
  }
  const rel = `${folder}/documents/${fileLabel(item)}`
  return { copy: { fromProject: item.file, rel }, link: rel }
}

export interface MarkdownResult {
  text: string
  /** Pictures to copy from the project, to paths relative to the .md file. */
  images: { fromProject: string; rel: string }[]
}

function entryMarkdown(item: Item, entry: Entry, options: ExportOptions, folder: string, images: MarkdownResult['images'], labels: ExportData['colorLabels']): string {
  const lines: string[] = []
  const where = [locationLabel(entry, true), sectionOf(entry) && `Section: ${sectionOf(entry)}`].filter(Boolean).join(' · ')
  const kind = entry.kind === 'area' ? 'Snapshot' : entry.kind === 'note' ? 'Note' : entry.listed ? 'Passage' : 'Highlight'
  const colour = labels[entry.color] ? ` · ${colorLabel(entry.color, labels)}` : ''
  lines.push(`### ${kind}${where ? `: ${md(where)}` : ''}${colour}`, '')
  const quote = quotedText(entry)
  if (quote) {
    lines.push(...`“${quote}”`.split('\n').map((l) => `> ${md(l)}`), '>', `> ${md(inTextCitation(item, entry))}`, '')
  } else if (entry.anchor) {
    lines.push(`*${md(inTextCitation(item, entry))}*`, '')
  }
  if (options.screenshots && entry.screenshot) {
    const rel = imagePath(folder, entry.screenshot)
    images.push({ fromProject: entry.screenshot, rel })
    const page = captionPage(entry)
    lines.push(`![Where this appears in ${md(fileLabel(item))}${page}](${encodeURI(rel)})`, '')
  }
  if (options.comments && entry.comment) {
    const text = htmlToMarkdown(entry.comment)
    if (text) lines.push('**My notes**', '', text, '')
  }
  if (options.tags && entry.tags.length) lines.push(`Tags: ${entry.tags.map((t) => `\`${t}\``).join(', ')}`, '')
  return lines.join('\n')
}

export function buildMarkdown(data: ExportData, options: ExportOptions, fileName: string): MarkdownResult {
  const folder = resourcesFolderFor(fileName)
  const images: MarkdownResult['images'] = []
  const out: string[] = []
  const exported = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  out.push(`# ${md(data.title)}`, '')
  out.push(`Research notes from ${md(data.scopeLabel)}, exported from FreedomResearchNotes on ${exported}. ${data.sources.length} source${data.sources.length === 1 ? '' : 's'}, ${countNotes(data)} note${countNotes(data) === 1 ? '' : 's'}.`, '')

  if (data.sources.length > 1) {
    out.push('## Contents', '')
    for (const src of data.sources) out.push(`- [${md(displayTitle(src.item))}](#${slug(displayTitle(src.item))})`)
    out.push('')
  }

  for (const src of data.sources) {
    out.push('---', '')
    if (src.path.length) out.push(`*${md(src.path.join(' › '))}*`, '')
    out.push(`## ${md(displayTitle(src.item))}`, '')
    if (src.item.type !== 'note' || src.item.meta?.title) {
      const doc = options.documents ? documentCopy(folder, src.item) : null
      if (doc) images.push(doc.copy)
      out.push(detailsMarkdown(src.item, doc?.link ?? null), '', `**Reference:** ${referenceMarkdown(src.item)}`, '')
    }
    if (src.page) {
      const page = htmlToMarkdown(src.page)
      if (page) out.push(page, '')
    }
    if (!src.entries.length && !src.page) out.push('*No notes yet.*', '')
    for (const entry of src.entries) out.push(entryMarkdown(src.item, entry, options, folder, images, data.colorLabels))
  }

  if (options.references) {
    const items = data.sources.filter((s) => s.item.type !== 'note' || s.item.meta?.title).map((s) => s.item)
    if (items.length) {
      out.push('---', '', '## References', '')
      for (const item of [...items].sort((a, b) => referenceSortKey(a).localeCompare(referenceSortKey(b)))) out.push(`- ${referenceMarkdown(item)}`)
      out.push('')
    }
  }
  return { text: `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`, images }
}

/** A heading's anchor as GitHub and most Markdown viewers make it. */
function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-')
}
