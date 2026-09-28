/**
 * The shapes of a project, as they are stored on disk.
 *
 * The project file (`<Project>.frnotes`) holds a Manifest: the tree of folders
 * and sources with each source's bibliographic details. The notes of a source
 * live in their own file under `notes/`, as a NotesDoc.
 */

export type ItemType = 'folder' | 'pdf' | 'html' | 'image' | 'web' | 'note'

/** A source is anything that can hold notes: every item but a folder. */
export type SourceType = Exclude<ItemType, 'folder'>

export type ColorName = 'yellow' | 'green' | 'blue' | 'pink' | 'purple' | 'orange'

export interface Author {
  family: string
  given: string
}

export type SourceKind =
  | 'article'
  | 'book'
  | 'chapter'
  | 'conference'
  | 'report'
  | 'thesis'
  | 'webpage'
  | 'preprint'
  | 'dataset'
  | 'other'

/** Bibliographic details of a source, used for citations and exports. */
export interface SourceMeta {
  kind?: SourceKind
  title?: string
  authors?: Author[]
  year?: string
  /** The journal, book, conference or website it appeared in. */
  publication?: string
  volume?: string
  issue?: string
  pages?: string
  publisher?: string
  doi?: string
  url?: string
  /** When a web page was read or captured (ISO date). */
  accessed?: string
  abstract?: string
  /** The BibTeX key, when the user wants a particular one. */
  citeKey?: string
}

export interface Item {
  id: string
  type: ItemType
  name: string
  /** The folder it is in; null for the top of the project. */
  parent: string | null
  /** The source file, relative to the project folder. */
  file?: string
  /** The notes file, relative to the project folder. */
  notesFile?: string
  meta?: SourceMeta
  size?: number
  sha1?: string
  added: string
  modified?: string
  /** When it was moved to the project's Trash. It keeps its folder, so Restore puts it back there. */
  trashed?: string
}

export interface Manifest {
  format: 'FreedomResearchNotes'
  version: number
  id: string
  name: string
  description: string
  created: string
  modified: string
  /** What each highlight colour means in this project, e.g. yellow: "Key finding". */
  colorLabels: Partial<Record<ColorName, string>>
  items: Item[]
}

/** A rectangle on a page, as fractions of the page's width and height. */
export interface NRect {
  /** The page, from 1. */
  p: number
  x: number
  y: number
  w: number
  h: number
}

export interface PdfAnchor {
  type: 'pdf'
  /** The page of the PDF, from 1. */
  page: number
  /** The page number printed on the page, when it differs (a journal article's "217"). Citations use it. */
  pageLabel?: string
  rects: NRect[]
  /** The paragraph on the page, counted from the top of the page. */
  paragraph?: number
  /** The heading of the section the passage is in. */
  section?: string
}

export interface HtmlAnchor {
  type: 'html'
  /** Character offsets into the page's text. */
  start: number
  end: number
  exact: string
  prefix: string
  suffix: string
  paragraph?: number
  section?: string
}

export interface ImageAnchor {
  type: 'image'
  rect: { x: number; y: number; w: number; h: number }
}

export type Anchor = PdfAnchor | HtmlAnchor | ImageAnchor

/**
 * One note, highlight or both.
 *
 * `highlight` draws it over the source; `listed` shows it in the Notes panel.
 * A plain highlight is only the first, "Add to Notes" only the second, and
 * "Highlight and Add to Notes" both.
 */
export interface Entry {
  id: string
  /** A passage of text, a snapshot of an area, or the user's own note. */
  kind: 'text' | 'area' | 'note'
  quote?: string
  /** The user's own words, as HTML. */
  comment: string
  color: ColorName
  highlight: boolean
  listed: boolean
  anchor?: Anchor
  /** A location typed by hand, for sources the app cannot point into, such as a printed book. */
  location?: string
  /** A picture of the place in the source, relative to the project folder. */
  screenshot?: string
  tags: string[]
  created: string
  modified: string
}

export interface NotesDoc {
  format: 'FreedomResearchNotes/notes'
  version: 1
  item: string
  /** A note page's own text, as HTML. */
  page?: string
  entries: Entry[]
}

export interface Settings {
  theme: 'light' | 'dark' | 'system'
  autoSave: boolean
  openLastProject: boolean
  lastProject: string | null
  recent: { path: string; name: string; at: number }[]
  layout: Partial<Layout> | null
  highlightColor: ColorName
  focusCommentOnAdd: boolean
  dehyphenate: boolean
  doiLookup: boolean
  /** Name imported papers "Author Year - Title" when their details are known for certain. */
  renameImports: boolean
  authorName: string
  darkPages: boolean
  citationStyle: 'apa'
}

export interface Layout {
  treeOpen: boolean
  viewerOpen: boolean
  notesOpen: boolean
  treeWidth: number
  notesWidth: number
  ribbon: boolean
}

/** What the main process returns when a project is opened. */
export interface OpenedProject {
  root: string
  manifestPath: string
  manifest: Manifest
  notes: Record<string, NotesDoc | null>
}

/** One result of importing a file or folder. */
export type ImportResult =
  | { kind: 'pdf' | 'html' | 'image'; file: string; name: string; size: number; sha1: string; source: string }
  | { kind: 'folder'; name: string; children: ImportResult[] }
  | { error: string; source: string }
