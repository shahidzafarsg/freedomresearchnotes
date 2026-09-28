/**
 * Interface state: what is selected and open, the panels, the tools, the
 * dialogs and the messages at the bottom of the window.
 */
import type { ReactNode } from 'react'
import { create } from 'zustand'
import type { ColorName, Entry, ItemType, Layout, Settings } from '../types'
import { call } from '../lib/api'
import { newId } from '../lib/util'

/** What a text selection in the document does straight away. */
export type Tool = 'select' | 'highlight' | 'highlightNote' | 'note' | 'area'

export type DialogKind =
  | 'newProject'
  | 'saveAs'
  | 'projectProps'
  | 'export'
  | 'details'
  | 'website'
  | 'preferences'
  | 'about'
  | 'help'
  | 'confirm'
  | 'prompt'
  | 'zotero'

export interface Dialog {
  kind: DialogKind
  props?: Record<string, unknown>
  /** New for each dialog opened, so one opened again starts afresh. */
  nonce: string
}

export interface Toast {
  id: string
  text: string
  tone?: 'info' | 'success' | 'error'
  action?: { label: string; run: () => void }
  ms?: number
}

export interface MenuItem {
  id?: string
  label?: string
  shortcut?: string
  icon?: ReactNode
  disabled?: boolean
  checked?: boolean
  danger?: boolean
  separator?: boolean
  items?: MenuItem[]
  onClick?: () => void
}

export interface ViewerStatus {
  kind: ItemType | null
  page: number
  pages: number
  /** Zoom as a percentage. */
  zoom: number
  canZoom: boolean
  canAnnotate: boolean
  hasSelection: boolean
}

export const DEFAULT_LAYOUT: Layout = {
  treeOpen: true,
  viewerOpen: true,
  notesOpen: true,
  treeWidth: 270,
  notesWidth: 400,
  ribbon: true,
}

interface UiState {
  settings: Settings | null
  dark: boolean
  layout: Layout
  /** Tree selection, in the order the items were selected. */
  selection: string[]
  /** The item a Shift+click range starts from. */
  anchor: string | null
  renaming: string | null
  /** Folders open in the tree. Kept per project on this computer, not in the project. */
  expanded: Record<string, boolean>
  /** The source shown in the document panel (or the folder shown there). */
  openItemId: string | null
  /** The note that was last picked in the Notes panel. */
  activeEntryId: string | null
  tool: Tool
  color: ColorName
  viewer: ViewerStatus
  /** Asks the document panel to show a note's place. */
  navRequest: { itemId: string; entryId: string; nonce: string } | null
  /** Asks the Notes panel to show a note, and perhaps to start editing it. */
  focusRequest: { entryId: string; edit: boolean; nonce: string } | null
  /** Asks the document panel to show a page and find words on it (from the project search). */
  findRequest: { itemId: string; page: number; query: string; nonce: string } | null
  dialog: Dialog | null
  toasts: Toast[]
  searchOpen: boolean
  findOpen: boolean
  contextMenu: { x: number; y: number; items: MenuItem[] } | null
  indexing: { done: number; total: number } | null
  busy: string | null
  fullScreen: boolean
}

export const useUi = create<UiState>()(() => ({
  settings: null,
  dark: false,
  layout: DEFAULT_LAYOUT,
  selection: [],
  anchor: null,
  renaming: null,
  expanded: {},
  openItemId: null,
  activeEntryId: null,
  tool: 'select',
  color: 'yellow',
  viewer: { kind: null, page: 0, pages: 0, zoom: 100, canZoom: false, canAnnotate: false, hasSelection: false },
  navRequest: null,
  focusRequest: null,
  findRequest: null,
  dialog: null,
  toasts: [],
  searchOpen: false,
  findOpen: false,
  contextMenu: null,
  indexing: null,
  busy: null,
  fullScreen: false,
}))

export const ui = () => useUi.getState()

// -- settings ------------------------------------------------------------------------------------

export async function updateSettings(patch: Partial<Settings>) {
  const current = ui().settings
  if (current) useUi.setState({ settings: { ...current, ...patch } })
  try {
    const next = await call<Settings>('settings:update', patch)
    useUi.setState({ settings: next })
  } catch {
    /* in a plain browser there is nowhere to keep them */
  }
}

let layoutTimer: ReturnType<typeof setTimeout> | undefined

export function setLayout(patch: Partial<Layout>) {
  const layout = { ...ui().layout, ...patch }
  useUi.setState({ layout })
  clearTimeout(layoutTimer)
  layoutTimer = setTimeout(() => void updateSettings({ layout }), 400)
}

// -- messages ------------------------------------------------------------------------------------

export function toast(text: string, options: Omit<Toast, 'id' | 'text'> = {}) {
  const id = newId()
  useUi.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, ...options }] }))
  const ms = options.ms ?? (options.action ? 7000 : options.tone === 'error' ? 6000 : 3200)
  setTimeout(() => dismissToast(id), ms)
  return id
}

export function dismissToast(id: string) {
  useUi.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

export function openDialog(kind: DialogKind, props?: Record<string, unknown>) {
  useUi.setState({ dialog: { kind, props, nonce: newId() }, contextMenu: null })
}

export function closeDialog() {
  useUi.setState({ dialog: null })
}

export function showContextMenu(x: number, y: number, items: MenuItem[]) {
  useUi.setState({ contextMenu: { x, y, items } })
}

/**
 * A question with buttons, answered with the index of the button chosen, or
 * -1 when the dialog is dismissed.
 */
export function ask(options: { title: string; message: string; detail?: string; buttons: string[]; danger?: number; cancel?: number }): Promise<number> {
  return new Promise((resolve) => openDialog('confirm', { ...options, resolve }))
}

/** Asks for a line of text. Resolves to null when cancelled. */
export function prompt(options: { title: string; label: string; value?: string; ok?: string; placeholder?: string }): Promise<string | null> {
  return new Promise((resolve) => openDialog('prompt', { ...options, resolve }))
}

// -- moving between notes and the document --------------------------------------------------------

/** Shows the place of a note in its source, opening the source if needed. */
export function requestNavigate(itemId: string, entryId: string) {
  useUi.setState((s) => ({
    openItemId: itemId,
    activeEntryId: entryId,
    navRequest: { itemId, entryId, nonce: newId() },
    layout: s.layout.viewerOpen ? s.layout : { ...s.layout, viewerOpen: true },
  }))
}

/** Opens a document at a page and finds words on it. */
export function requestFind(itemId: string, page: number, query: string) {
  useUi.setState((s) => ({
    openItemId: itemId,
    selection: [itemId],
    findRequest: { itemId, page, query, nonce: newId() },
    findOpen: true,
    layout: s.layout.viewerOpen ? s.layout : { ...s.layout, viewerOpen: true },
  }))
}

/** Shows a note in the Notes panel. */
export function requestFocus(entry: Entry | string, edit = false) {
  const entryId = typeof entry === 'string' ? entry : entry.id
  useUi.setState((s) => ({
    activeEntryId: entryId,
    focusRequest: { entryId, edit, nonce: newId() },
    layout: s.layout.notesOpen ? s.layout : { ...s.layout, notesOpen: true },
  }))
}
