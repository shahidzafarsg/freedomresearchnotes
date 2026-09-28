/**
 * Projects from Zotero: its collections become folders, its items become
 * sources with their full details and their PDFs copied into the project, its
 * notes become notes, and the highlights and comments made in Zotero's PDF
 * reader become highlights here, in the same places.
 */
import type { ColorName, Entry, ImportResult, Item, NRect, SourceKind, SourceMeta } from '../types'
import { call } from '../lib/api'
import { COLORS, COLOR_NAMES } from '../lib/colors'
import { closePdf, locatePassage, openPdf } from '../lib/pdf'
import { startIndexing } from '../lib/search'
import { cleanRichHtml, newId, nowIso, textToHtml } from '../lib/util'
import { addItems, makeEntry, nameFromDetails, renameItem, reserveNotesFile, setExpanded, stripEmpty, uniqueName } from './actions'
import { editNotes, getProject, isTrashed, saveNow } from './project'
import { ui } from './ui'

export interface ZoteroLocation {
  dataDir: string | null
  baseAttachmentPath: string | null
}

export interface ZoteroLibrary {
  id: number
  type: 'user' | 'group'
  name: string
  count: number
}

export interface ZoteroCollection {
  id: number
  key: string
  name: string
  parent: number | null
  library: number
  count: number
}

interface ZAnnotation {
  key: string
  /** 1 highlight, 2 note, 3 image, 4 ink, 5 underline, 6 text. */
  type: number
  text: string
  comment: string
  color: string
  pageLabel: string
  position: { pageIndex?: number; rects?: number[][] } | null
  tags: string[]
  added: string | null
  modified: string | null
}

interface ZAttachment {
  id: number
  key: string
  contentType: string
  linkMode: number
  title: string
  url: string
  file: string | null
  exists: boolean
  annotations: ZAnnotation[]
}

interface ZNote {
  key: string
  html: string
  title: string
  added: string | null
  modified: string | null
}

interface ZItem {
  key: string
  type: string
  fields: Record<string, string>
  creators: { family: string; given: string; type: string }[]
  tags: string[]
  folder: string | null
  added: string | null
  attachments: ZAttachment[]
  notes: ZNote[]
}

export interface ZoteroImportOptions {
  dataDir: string
  libraryID: number
  /** null for the whole library. */
  collectionID: number | null
  /** Put everything in a new folder of this name, rather than straight into `parent`. */
  folder?: string
  subcollections: boolean
  notes: boolean
  annotations: boolean
}

export interface ZoteroSummary {
  items: number
  files: number
  notes: number
  highlights: number
  missing: number
  duplicates: number
}

const KINDS: Record<string, SourceKind> = {
  journalArticle: 'article',
  magazineArticle: 'article',
  newspaperArticle: 'article',
  book: 'book',
  bookSection: 'chapter',
  encyclopediaArticle: 'chapter',
  dictionaryEntry: 'chapter',
  conferencePaper: 'conference',
  report: 'report',
  thesis: 'thesis',
  webpage: 'webpage',
  blogPost: 'webpage',
  forumPost: 'webpage',
  preprint: 'preprint',
  dataset: 'dataset',
}

/**
 * Zotero allows a little markup in titles, such as <i>, <sup> and
 * <span class="nocase">: the words are kept and the markup goes.
 */
function plain(text: string | undefined): string | undefined {
  if (!text) return text
  const doc = new DOMParser().parseFromString(`<body>${text}</body>`, 'text/html')
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** An item's details, from Zotero's fields. */
function metaOf(z: ZItem): SourceMeta {
  const f = z.fields
  const people = z.creators.filter((c) => c.family || c.given)
  const authors = people.filter((c) => c.type === 'author')
  const extra = f.extra ?? ''
  return stripEmpty<SourceMeta>({
    kind: KINDS[z.type] ?? 'other',
    title: plain(f.title || f.caseName || f.nameOfAct || f.subject),
    authors: (authors.length ? authors : people).map((c) => ({ family: c.family, given: c.given })),
    year: (f.date ?? '').match(/\d{4}/)?.[0],
    publication: plain(
      f.publicationTitle || f.bookTitle || f.proceedingsTitle || f.websiteTitle || f.blogTitle || f.forumTitle || f.encyclopediaTitle || f.dictionaryTitle || f.programTitle || f.seriesTitle,
    ),
    volume: f.volume,
    issue: f.issue,
    pages: f.pages,
    publisher: f.publisher || f.institution || f.university || f.company || f.label || f.distributor || f.studio || f.network,
    doi: f.DOI || extra.match(/^DOI:\s*(10\.\S+)/im)?.[1],
    url: f.url,
    accessed: f.accessDate ? `${f.accessDate.replace(' ', 'T')}Z` : undefined,
    abstract: f.abstractNote,
    citeKey: f.citationKey || extra.match(/^Citation Key:\s*(\S+)/im)?.[1],
  })
}

/** Zotero's highlight colours, and the nearest of ours for any other. */
const ZOTERO_COLORS: Record<string, ColorName> = {
  '#ffd400': 'yellow',
  '#ff6666': 'pink',
  '#5fb236': 'green',
  '#2ea8e5': 'blue',
  '#a28ae5': 'purple',
  '#e56eee': 'pink',
  '#f19837': 'orange',
  '#aaaaaa': 'yellow',
}

function colorFor(hex: string): ColorName {
  const known = ZOTERO_COLORS[hex.toLowerCase()]
  if (known) return known
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const [r, g, b] = rgb(hex.length === 7 ? hex : '#ffd400')
  let best: ColorName = 'yellow'
  let bestDist = Infinity
  for (const name of COLOR_NAMES) {
    const [r2, g2, b2] = rgb(COLORS[name].line)
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2
    if (d < bestDist) {
      bestDist = d
      best = name
    }
  }
  return best
}

/** Zotero's annotations on a PDF, as highlights and notes here. */
async function convertAnnotations(item: Item, annotations: ZAnnotation[]): Promise<Entry[]> {
  const doc = await openPdf(await call<Uint8Array>('project:readFile', item.file))
  const out: Entry[] = []
  try {
    for (const a of annotations) {
      const pageIndex = a.position?.pageIndex
      if (typeof pageIndex !== 'number' || pageIndex < 0 || pageIndex >= doc.numPages) continue
      const pageNo = pageIndex + 1
      const vp = (await doc.getPage(pageNo)).getViewport({ scale: 1 })
      const rects: NRect[] = (a.position?.rects ?? [])
        .filter((r) => Array.isArray(r) && r.length === 4)
        .map(([x1, y1, x2, y2]) => {
          const [ax, ay] = vp.convertToViewportPoint(x1, y1)
          const [bx, by] = vp.convertToViewportPoint(x2, y2)
          return { p: pageNo, x: Math.min(ax, bx) / vp.width, y: Math.min(ay, by) / vp.height, w: Math.abs(bx - ax) / vp.width, h: Math.abs(by - ay) / vp.height }
        })
      const common = {
        color: colorFor(a.color),
        comment: a.comment ? textToHtml(a.comment) : '',
        tags: a.tags,
        created: a.added ?? nowIso(),
        modified: a.modified ?? nowIso(),
      }
      const pageLabel = a.pageLabel && a.pageLabel !== String(pageNo) ? a.pageLabel : undefined
      if ((a.type === 1 || a.type === 5) && rects.length) {
        const where = await locatePassage(doc, rects[0])
        out.push(makeEntry({ ...common, kind: 'text', quote: a.text || undefined, highlight: true, listed: true, anchor: { type: 'pdf', page: pageNo, pageLabel, rects, paragraph: where.paragraph, section: where.section } }))
      } else if (a.type === 3 && rects.length) {
        out.push(makeEntry({ ...common, kind: 'area', highlight: true, listed: true, anchor: { type: 'pdf', page: pageNo, pageLabel, rects: rects.slice(0, 1) } }))
      } else if (a.type === 2) {
        const pin = rects[0] ? [{ ...rects[0], w: 0.02, h: 0.015 }] : []
        out.push(makeEntry({ ...common, kind: 'note', listed: true, anchor: { type: 'pdf', page: pageNo, pageLabel, rects: pin } }))
      } else if (a.comment) {
        out.push(makeEntry({ ...common, kind: 'note', listed: true, anchor: { type: 'pdf', page: pageNo, pageLabel, rects: [] } }))
      }
    }
  } finally {
    closePdf(doc)
  }
  return out
}

function noteEntry(note: ZNote): Entry {
  return makeEntry({
    kind: 'note',
    comment: cleanRichHtml(note.html),
    listed: true,
    created: note.added ?? nowIso(),
    modified: note.modified ?? nowIso(),
  })
}

const isPdf = (a: ZAttachment) => a.contentType === 'application/pdf' || /\.pdf$/i.test(a.file ?? '')
const isPage = (a: ZAttachment) => a.contentType === 'text/html' || /\.x?html?$/i.test(a.file ?? '')

/**
 * Imports from Zotero into the open project, under `parent`. The files are
 * copied; Zotero's library is only read.
 */
export async function importFromZotero(options: ZoteroImportOptions, parent: string | null, progress: (text: string, fraction?: number) => void): Promise<ZoteroSummary> {
  progress('Reading the Zotero library…', 0)
  const plan = await call<{ folders: { key: string; name: string; parent: string | null }[]; items: ZItem[] }>('zotero:read', {
    dataDir: options.dataDir,
    libraryID: options.libraryID,
    collectionID: options.collectionID,
    subcollections: options.subcollections,
  })
  const summary: ZoteroSummary = { items: 0, files: 0, notes: 0, highlights: 0, missing: 0, duplicates: 0 }

  if (options.folder) {
    const id = newId()
    addItems([{ id, type: 'folder', name: uniqueName(parent, options.folder), parent, added: nowIso() }])
    setExpanded(parent, true)
    parent = id
  }

  const folderIds = new Map<string, string>()
  for (const f of plan.folders) {
    const where = f.parent ? folderIds.get(f.parent) ?? parent : parent
    const id = newId()
    addItems([{ id, type: 'folder', name: uniqueName(where, f.name), parent: where, added: nowIso() }])
    folderIds.set(f.key, id)
  }
  setExpanded(parent, true)

  const rename = ui().settings?.renameImports !== false
  for (const [n, z] of plan.items.entries()) {
    const meta = metaOf(z)
    const title = meta.title || 'Untitled'
    progress(`Importing ${n + 1} of ${plan.items.length}: ${title.slice(0, 70)}`, n / Math.max(1, plan.items.length))
    const where = z.folder ? folderIds.get(z.folder) ?? parent : parent
    const created: Item[] = []

    const files = z.attachments.filter((a) => a.exists && a.file && (isPdf(a) || isPage(a))).sort((a, b) => Number(isPdf(b)) - Number(isPdf(a)))
    summary.missing += z.attachments.filter((a) => a.linkMode !== 3 && !a.exists && isPdf(a)).length
    for (const att of files) {
      let imported: ImportResult | undefined
      try {
        imported = (await call<ImportResult[]>('project:import', [att.file]))[0]
      } catch {
        imported = undefined
      }
      if (!imported || 'error' in imported || imported.kind === 'folder') {
        summary.missing++
        continue
      }
      const result = imported
      const items = getProject().manifest?.items ?? []
      if (items.some((i) => i.sha1 === result.sha1 && !isTrashed(items, i))) {
        await call('project:discard', result.file).catch(() => {})
        summary.duplicates++
        continue
      }
      const id = newId()
      const first = created.length === 0
      const item: Item = {
        id,
        type: result.kind,
        name: result.name,
        parent: where,
        file: result.file,
        size: result.size,
        sha1: result.sha1,
        added: z.added ?? nowIso(),
        meta: first ? meta : { ...meta, title: att.title ? `${title} (${att.title})` : title },
      }
      item.notesFile = await reserveNotesFile(item.name, id)
      addItems([item])
      created.push(item)
      summary.files++
      if (options.annotations && att.annotations.length && result.kind === 'pdf') {
        try {
          const entries = await convertAnnotations(item, att.annotations)
          if (entries.length) {
            editNotes(id, (d) => ({ ...d, entries: [...d.entries, ...entries] }))
            summary.highlights += entries.length
          }
        } catch {
          /* a PDF pdf.js cannot read keeps its file, without the highlights */
        }
      }
      if (rename && first && result.kind === 'pdf') {
        const name = nameFromDetails(meta)
        if (name && name !== item.name) await renameItem(id, name)
      }
    }

    if (!created.length) {
      // No file: a web link, or a reference to take notes on, such as a printed book.
      const url = meta.url || z.attachments.find((a) => a.linkMode === 3)?.url
      const id = newId()
      const type: Item['type'] = url && meta.kind === 'webpage' ? 'web' : 'note'
      const name = uniqueName(where, rename ? nameFromDetails(meta) || title : title)
      const item: Item = { id, type, name, parent: where, added: z.added ?? nowIso(), meta: stripEmpty({ ...meta, url }) }
      item.notesFile = await reserveNotesFile(name, id, type === 'note' ? '' : undefined)
      addItems([item])
      created.push(item)
    }

    if (options.notes && z.notes.length) {
      const entries = z.notes.map(noteEntry).filter((e) => e.comment)
      editNotes(created[0].id, (d) => ({ ...d, entries: [...d.entries, ...entries] }))
      summary.notes += entries.length
    }
    summary.items++
    // A long import is saved as it goes, so nothing is lost if it is interrupted.
    if (summary.items % 20 === 0) await saveNow()
  }

  progress('Saving the project…', 1)
  await saveNow()
  startIndexing()
  return summary
}
