/**
 * What an export contains: the sources in the chosen scope, in tree order,
 * each with its notes in the order they appear in the source.
 */
import type { ColorName, Entry, Item } from '../../types'
import { call } from '../api'
import { folderPath, getProject, isTrashed, updateEntry } from '../../store/project'
import { saveScreenshot } from '../../store/actions'
import { COLORS } from '../colors'
import { closePdf, locatePassage, openPdf, passageCrop, renderRegion } from '../pdf'

export type ExportScope = { kind: 'project' } | { kind: 'folder'; id: string } | { kind: 'item'; id: string }

export type ExportFormat = 'docx' | 'markdown' | 'html' | 'bibtex' | 'pdf'

export interface ExportOptions {
  /** A picture of the place in the source each passage came from. */
  screenshots: boolean
  /** The user's own comments. */
  comments: boolean
  /** Highlights that were never added to the notes. */
  highlights: boolean
  tags: boolean
  /** A reference list at the end (Word and Markdown). */
  references: boolean
  /** The text of note pages. */
  notePages: boolean
  /** BibTeX: put the notes in each entry's annote field. */
  bibNotes: boolean
  /** Web page and Markdown: copy the source documents into the export's folder and link to them. */
  documents: boolean
}

export const DEFAULT_OPTIONS: ExportOptions = {
  screenshots: true,
  comments: true,
  highlights: false,
  tags: true,
  references: true,
  notePages: true,
  bibNotes: true,
  documents: false,
}

export interface ExportSource {
  item: Item
  /** The folders it is in, from the top of the project. */
  path: string[]
  entries: Entry[]
  page?: string
}

export interface ExportData {
  title: string
  scopeLabel: string
  sources: ExportSource[]
  colorLabels: Partial<Record<ColorName, string>>
}

/** Sorts notes into reading order: page, then down the page, then across. */
export function readingOrder(entries: Entry[]): Entry[] {
  const key = (e: Entry): number[] => {
    const a = e.anchor
    if (a?.type === 'pdf') {
      const r = a.rects[0]
      return [0, a.page, r ? r.y : -1, r ? r.x : 0]
    }
    if (a?.type === 'html') return [0, 0, a.start, 0]
    if (a?.type === 'image') return [0, 0, a.rect.y, a.rect.x]
    return [1, Date.parse(e.created) || 0, 0, 0]
  }
  return [...entries].sort((x, y) => {
    const a = key(x)
    const b = key(y)
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]
    return 0
  })
}

/** The sources of a scope in tree order, with the notes the options ask for. */
export function gather(scope: ExportScope, options: ExportOptions): ExportData {
  const { manifest, notes } = getProject()
  if (!manifest) return { title: '', scopeLabel: '', sources: [], colorLabels: {} }
  const items = manifest.items
  const out: ExportSource[] = []
  const add = (item: Item) => {
    if (item.type === 'folder' || isTrashed(items, item)) return
    const doc = notes[item.id]
    const entries = readingOrder((doc?.entries ?? []).filter((e) => e.listed || (options.highlights && e.highlight)))
    const page = item.type === 'note' && options.notePages ? doc?.page : undefined
    out.push({ item, path: folderPath(items, item), entries, page })
  }
  const walk = (parent: string | null) => {
    for (const i of items) {
      if (i.parent !== parent || i.trashed) continue
      if (i.type === 'folder') walk(i.id)
      else add(i)
    }
  }
  let scopeLabel = 'the whole project'
  if (scope.kind === 'project') walk(null)
  else if (scope.kind === 'folder') {
    walk(scope.id)
    scopeLabel = `the folder “${items.find((i) => i.id === scope.id)?.name ?? ''}”`
  } else {
    const item = items.find((i) => i.id === scope.id)
    if (item) add(item)
    scopeLabel = `“${item?.name ?? ''}”`
  }
  return { title: manifest.name, scopeLabel, sources: out, colorLabels: manifest.colorLabels ?? {} }
}

/**
 * Makes sure every passage from a PDF has its picture, drawing any that are
 * missing (notes made before a picture could be taken, or a picture deleted by
 * hand). Pictures are saved in the project, so this happens once.
 */
export async function ensureScreenshots(data: ExportData, progress: (text: string) => void) {
  for (const src of data.sources) {
    const item = src.item
    if (!item.file?.toLowerCase().endsWith('.pdf')) continue
    const wanting: Entry[] = []
    for (const e of src.entries) {
      if (e.anchor?.type !== 'pdf' || !e.anchor.rects.length) continue
      if (e.screenshot && (await call<boolean>('project:exists', e.screenshot).catch(() => false))) continue
      wanting.push(e)
    }
    if (!wanting.length) continue
    progress(`Drawing the places of ${wanting.length} passage${wanting.length === 1 ? '' : 's'} in “${item.name}”…`)
    let doc
    try {
      doc = await openPdf(await call<Uint8Array>('project:readFile', item.file))
    } catch {
      continue
    }
    try {
      for (const e of wanting) {
        const a = e.anchor
        if (a?.type !== 'pdf') continue
        const onPage = a.rects.filter((r) => r.p === a.page)
        const rects = onPage.length ? onPage : a.rects
        const { block, layout } = await locatePassage(doc, rects[0])
        const crop = e.kind === 'area' ? { x: rects[0].x, y: rects[0].y, w: rects[0].w, h: rects[0].h } : passageCrop(rects, block, layout.lines)
        const png = await renderRegion(doc, rects[0].p, crop, e.kind === 'area' ? [] : rects, COLORS[e.color].mark)
        const screenshot = await saveScreenshot(item, e, png)
        updateEntry(item.id, e.id, { screenshot })
        e.screenshot = screenshot
      }
    } finally {
      closePdf(doc)
    }
  }
}

/** The file name of a source, for "Document" lines in exports. */
export function fileLabel(item: Item): string {
  if (!item.file) return item.type === 'note' ? 'Note page' : item.meta?.url ?? ''
  return item.file.slice(item.file.lastIndexOf('/') + 1)
}

export function countNotes(data: ExportData): number {
  return data.sources.reduce((n, s) => n + s.entries.length, 0)
}
