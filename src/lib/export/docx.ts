/**
 * Export to a Word document. Each source has its details and reference, and
 * each note shows exactly where it came from: document, page, paragraph and
 * section, the passage as quoted, a picture of the place on the page, and the
 * citation to use for it.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IRunOptions,
  type ParagraphChild,
} from 'docx'
import type { ColorName, Entry, Item } from '../../types'
import { call } from '../api'
import { COLORS, colorLabel } from '../colors'
import { KIND_LABELS, apaReference, authorsToText, displayTitle, captionPage, inTextCitation, locationLabel, quotedText, referenceSortKey, sectionOf } from '../citation'
import { formatDate, pngSize } from '../util'
import { type ExportData, type ExportOptions, countNotes, fileLabel } from './gather'

const FONT = 'Calibri'
const GREY = '6B7280'
const MAX_IMAGE_WIDTH = 580

const hex = (css: string) => css.replace('#', '').toUpperCase()

// -- the notes' own formatting, from HTML ------------------------------------------------------------

interface RunStyle {
  bold?: boolean
  italics?: boolean
  underline?: boolean
  strike?: boolean
  code?: boolean
  highlight?: boolean
  sub?: boolean
  sup?: boolean
}

function runsOf(node: Node, style: RunStyle, out: ParagraphChild[]) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ')
    if (!text) return
    out.push(textRun(text, style))
    return
  }
  if (!(node instanceof HTMLElement)) return
  const tag = node.tagName
  if (tag === 'BR') {
    out.push(new TextRun({ text: '', break: 1 }))
    return
  }
  const next: RunStyle = { ...style }
  if (tag === 'STRONG' || tag === 'B') next.bold = true
  if (tag === 'EM' || tag === 'I') next.italics = true
  if (tag === 'U') next.underline = true
  if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') next.strike = true
  if (tag === 'CODE') next.code = true
  if (tag === 'MARK') next.highlight = true
  if (tag === 'SUB') next.sub = true
  if (tag === 'SUP') next.sup = true
  if (tag === 'A') {
    const href = node.getAttribute('href') ?? ''
    const children: ParagraphChild[] = []
    node.childNodes.forEach((c) => runsOf(c, next, children))
    if (/^(https?|mailto):/i.test(href)) {
      out.push(new ExternalHyperlink({ link: href, children }))
      return
    }
    out.push(...children)
    return
  }
  node.childNodes.forEach((c) => runsOf(c, next, out))
}

function textRun(text: string, style: RunStyle, extra: IRunOptions = {}): TextRun {
  return new TextRun({
    text,
    bold: style.bold,
    italics: style.italics,
    underline: style.underline ? {} : undefined,
    strike: style.strike,
    font: style.code ? 'Consolas' : undefined,
    highlight: style.highlight ? 'yellow' : undefined,
    subScript: style.sub,
    superScript: style.sup,
    ...extra,
  })
}

let listInstance = 0

/** The paragraphs of a note written in the editor. */
function htmlParagraphs(html: string): Paragraph[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out: Paragraph[] = []
  const block = (el: Element, opts: { quote?: boolean } = {}) => {
    const tag = el.tagName
    if (tag === 'UL' || tag === 'OL') {
      const instance = ++listInstance
      el.querySelectorAll(':scope > li').forEach((li) => {
        const children: ParagraphChild[] = []
        li.childNodes.forEach((c) => {
          if (c instanceof HTMLElement && (c.tagName === 'UL' || c.tagName === 'OL')) return
          if (c instanceof HTMLElement && c.tagName === 'P') c.childNodes.forEach((cc) => runsOf(cc, {}, children))
          else runsOf(c, {}, children)
        })
        out.push(
          new Paragraph({
            children,
            numbering: tag === 'OL' ? { reference: 'frn-ordered', level: 0, instance } : { reference: 'frn-bullets', level: 0 },
            spacing: { after: 60 },
          }),
        )
        li.querySelectorAll(':scope > ul, :scope > ol').forEach((sub) => block(sub))
      })
      return
    }
    if (tag === 'BLOCKQUOTE') {
      el.childNodes.forEach((c) => (c instanceof HTMLElement ? block(c, { quote: true }) : null))
      return
    }
    const children: ParagraphChild[] = []
    el.childNodes.forEach((c) => runsOf(c, opts.quote ? { italics: true } : {}, children))
    if (!children.length) return
    const heading = /^H[1-3]$/.test(tag)
    out.push(
      new Paragraph({
        children,
        heading: heading ? HeadingLevel.HEADING_4 : undefined,
        indent: opts.quote ? { left: 480 } : undefined,
        spacing: { after: 100 },
      }),
    )
  }
  for (const node of Array.from(doc.body.childNodes)) {
    if (node instanceof HTMLElement) block(node)
    else if (node.textContent?.trim()) out.push(new Paragraph({ children: [new TextRun(node.textContent.trim())] }))
  }
  return out
}

// -- pieces of the document -------------------------------------------------------------------------

function detailRow(label: string, value: ParagraphChild[] | string): TableRow {
  const children = typeof value === 'string' ? [new TextRun({ text: value })] : value
  return new TableRow({
    children: [
      new TableCell({
        width: { size: 22, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' },
        children: [new Paragraph({ children: [new TextRun({ text: label, bold: true, color: '374151', size: 18 })] })],
      }),
      new TableCell({
        width: { size: 78, type: WidthType.PERCENTAGE },
        children: [new Paragraph({ children: children.map((c) => c) })],
      }),
    ],
  })
}

function detailsTable(item: Item): Table {
  const m = item.meta ?? {}
  const rows: TableRow[] = [detailRow('Document', fileLabel(item))]
  if (m.title) rows.push(detailRow('Title', m.title))
  const authors = authorsToText(m.authors).split('\n').filter(Boolean).join('; ')
  if (authors) rows.push(detailRow('Authors', authors))
  if (m.year) rows.push(detailRow('Year', m.year))
  if (m.kind) rows.push(detailRow('Type', KIND_LABELS[m.kind]))
  if (m.publication) rows.push(detailRow('Published in', [m.publication, m.volume && `vol. ${m.volume}`, m.issue && `no. ${m.issue}`, m.pages && `pp. ${m.pages}`].filter(Boolean).join(', ')))
  if (m.publisher) rows.push(detailRow('Publisher', m.publisher))
  if (m.doi) rows.push(detailRow('DOI', [new ExternalHyperlink({ link: `https://doi.org/${m.doi}`, children: [new TextRun({ text: m.doi, style: 'Hyperlink' })] })]))
  if (m.url) rows.push(detailRow('Web address', [new ExternalHyperlink({ link: m.url, children: [new TextRun({ text: m.url, style: 'Hyperlink' })] })]))
  if (m.accessed) rows.push(detailRow(item.file ? 'Captured' : 'Accessed', formatDate(m.accessed, true)))
  rows.push(detailRow('Reference', apaReference(item).map((r) => new TextRun({ text: r.text, italics: r.italic }))))
  const line = { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' }
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows,
    borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
  })
}

async function screenshotParagraphs(item: Item, entry: Entry, figure: number): Promise<Paragraph[]> {
  if (!entry.screenshot) return []
  let data: Uint8Array
  try {
    data = await call<Uint8Array>('project:readFile', entry.screenshot)
  } catch {
    return []
  }
  const size = pngSize(data)
  if (!size) return []
  // Pictures are drawn at 180 dpi; at half size they print a little larger than the page.
  const width = Math.min(MAX_IMAGE_WIDTH, Math.round(size.width / 2))
  const height = Math.round((size.height * width) / size.width)
  const where = captionPage(entry)
  return [
    new Paragraph({
      children: [new ImageRun({ type: 'png', data, transformation: { width, height }, altText: { name: `Figure ${figure}`, description: `The place of this note in ${fileLabel(item)}${where}`, title: `Figure ${figure}` } })],
      spacing: { before: 80, after: 40 },
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 2 }, bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 2 }, left: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 2 }, right: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 2 } },
    }),
    new Paragraph({
      children: [new TextRun({ text: `Figure ${figure}. `, bold: true, size: 17, color: GREY }), new TextRun({ text: `Where this appears in ${fileLabel(item)}${where}.`, size: 17, color: GREY })],
      spacing: { after: 120 },
    }),
  ]
}

async function entryParagraphs(item: Item, entry: Entry, options: ExportOptions, figure: { n: number }, labels: Partial<Record<ColorName, string>>): Promise<Paragraph[]> {
  const out: Paragraph[] = []
  const color = COLORS[entry.color]
  const where = [locationLabel(entry, true), sectionOf(entry) && `Section: ${sectionOf(entry)}`].filter(Boolean).join(' · ')
  const kind = entry.kind === 'area' ? 'Snapshot' : entry.kind === 'note' ? 'Note' : entry.listed ? 'Passage' : 'Highlight'
  out.push(
    new Paragraph({
      children: [
        new TextRun({ text: kind.toUpperCase(), bold: true, size: 16, color: hex(color.line), characterSpacing: 20 }),
        new TextRun({ text: where ? `   ${where}` : '', bold: true, size: 18, color: '374151' }),
        new TextRun({ text: labels[entry.color] ? `   ${colorLabel(entry.color, labels)}` : '', size: 16, color: GREY }),
      ],
      spacing: { before: 280, after: 80 },
      keepNext: true,
    }),
  )
  const quote = quotedText(entry)
  if (quote) {
    out.push(
      new Paragraph({
        children: [new TextRun({ text: `“${quote}”`, italics: true, font: 'Georgia', size: 21 })],
        indent: { left: 240 },
        border: { left: { style: BorderStyle.SINGLE, size: 24, color: hex(color.line), space: 8 } },
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: hex(color.soft) },
        spacing: { after: 60 },
      }),
    )
  }
  if (quote || entry.anchor) {
    out.push(
      new Paragraph({
        children: [new TextRun({ text: inTextCitation(item, entry), size: 18, color: GREY })],
        alignment: AlignmentType.RIGHT,
        spacing: { after: 80 },
      }),
    )
  }
  if (options.screenshots && entry.screenshot) {
    const shots = await screenshotParagraphs(item, entry, figure.n + 1)
    if (shots.length) {
      figure.n++
      out.push(...shots)
    }
  }
  if (options.comments && entry.comment) {
    const comment = htmlParagraphs(entry.comment)
    if (comment.length) {
      out.push(new Paragraph({ children: [new TextRun({ text: 'My notes', bold: true, size: 18, color: '0F766E' })], spacing: { before: 60, after: 40 }, keepNext: true }))
      out.push(...comment)
    }
  }
  if (options.tags && entry.tags.length) {
    out.push(new Paragraph({ children: [new TextRun({ text: 'Tags: ', bold: true, size: 18, color: GREY }), new TextRun({ text: entry.tags.join(', '), size: 18, color: GREY })], spacing: { after: 60 } }))
  }
  return out
}

// -- the document -------------------------------------------------------------------------------------

export async function buildDocx(data: ExportData, options: ExportOptions, progress: (text: string) => void): Promise<Uint8Array> {
  listInstance = 0
  const figure = { n: 0 }
  const children: (Paragraph | Table)[] = []
  const exported = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

  children.push(new Paragraph({ text: data.title, heading: HeadingLevel.TITLE }))
  children.push(
    new Paragraph({
      children: [
        new TextRun({ text: `Research notes from ${data.scopeLabel}, exported from FreedomResearchNotes on ${exported}. `, color: GREY }),
        new TextRun({ text: `${data.sources.length} source${data.sources.length === 1 ? '' : 's'}, ${countNotes(data)} note${countNotes(data) === 1 ? '' : 's'}.`, color: GREY }),
      ],
      spacing: { after: 240 },
    }),
  )

  let lastPath = ''
  for (const [i, src] of data.sources.entries()) {
    progress(`Writing “${src.item.name}” (${i + 1} of ${data.sources.length})…`)
    const path = src.path.join(' › ')
    if (path !== lastPath && path) {
      children.push(new Paragraph({ children: [new TextRun({ text: path, bold: true, color: '0F766E', size: 20 })], spacing: { before: 360, after: 60 } }))
    }
    lastPath = path
    children.push(new Paragraph({ text: displayTitle(src.item), heading: HeadingLevel.HEADING_1, pageBreakBefore: i > 0 && !path }))
    if (src.item.type !== 'note' || src.item.meta?.title) {
      children.push(detailsTable(src.item))
    }
    if (src.page) {
      children.push(new Paragraph({ text: 'Note page', heading: HeadingLevel.HEADING_2 }))
      children.push(...htmlParagraphs(src.page))
    }
    if (!src.entries.length && !src.page) {
      children.push(new Paragraph({ children: [new TextRun({ text: 'No notes yet.', italics: true, color: GREY })], spacing: { before: 120 } }))
    }
    for (const entry of src.entries) children.push(...(await entryParagraphs(src.item, entry, options, figure, data.colorLabels)))
  }

  if (options.references) {
    const sources = data.sources.filter((s) => s.item.type !== 'note' || s.item.meta?.title).map((s) => s.item)
    if (sources.length) {
      children.push(new Paragraph({ text: 'References', heading: HeadingLevel.HEADING_1, pageBreakBefore: true }))
      for (const item of [...sources].sort((a, b) => referenceSortKey(a).localeCompare(referenceSortKey(b)))) {
        children.push(
          new Paragraph({
            children: apaReference(item).map((r) => new TextRun({ text: r.text, italics: r.italic })),
            indent: { left: 720, hanging: 720 },
            spacing: { after: 160, line: 360 },
          }),
        )
      }
    }
  }

  const doc = new Document({
    creator: 'FreedomResearchNotes',
    title: `${data.title}: research notes`,
    description: `Research notes exported from FreedomResearchNotes on ${exported}`,
    styles: {
      default: { document: { run: { font: FONT, size: 22 }, paragraph: { spacing: { after: 120 } } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { size: 48, bold: true, color: '0F3F3C', font: FONT }, paragraph: { spacing: { after: 120 } } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 32, bold: true, color: '115E59', font: FONT }, paragraph: { spacing: { before: 240, after: 160 }, keepNext: true } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 26, bold: true, color: '1F2937', font: FONT }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true } },
        { id: 'Heading4', name: 'Heading 4', basedOn: 'Normal', next: 'Normal', run: { size: 22, bold: true, font: FONT }, paragraph: { spacing: { before: 120, after: 60 } } },
      ],
      characterStyles: [{ id: 'Hyperlink', name: 'Hyperlink', basedOn: 'DefaultParagraphFont', run: { color: '0F766E', underline: {} } }],
    },
    numbering: {
      config: [
        { reference: 'frn-bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 260 } } } }] },
        { reference: 'frn-ordered', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] },
      ],
    },
    sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }],
  })
  const buffer = await Packer.toArrayBuffer(doc)
  return new Uint8Array(buffer)
}
