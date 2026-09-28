/**
 * The open project: its manifest, the notes of every source, and what has
 * changed since the last save.
 *
 * Changes to the tree (importing, renaming, moving, deleting) touch files on
 * disk, so they are saved at once. Changes to notes are saved a moment after
 * each edit when AutoSave is on (the default), or by File > Save.
 */
import { create } from 'zustand'
import type { Entry, Item, Manifest, NotesDoc } from '../types'
import { call } from '../lib/api'
import { errorMessage, nowIso } from '../lib/util'

export const MANIFEST_KEY = '__manifest'

export interface ProjectState {
  root: string | null
  manifestPath: string | null
  manifest: Manifest | null
  /** Notes by item id. */
  notes: Record<string, NotesDoc>
  /** Item ids whose notes changed, and MANIFEST_KEY when the manifest did. */
  dirty: Record<string, true>
  saveState: 'saved' | 'unsaved' | 'saving' | 'error'
  saveError: string | null
  lastSaved: number | null
}

export const useProject = create<ProjectState>()(() => ({
  root: null,
  manifestPath: null,
  manifest: null,
  notes: {},
  dirty: {},
  saveState: 'saved',
  saveError: null,
  lastSaved: null,
}))

export const getProject = () => useProject.getState()

// -- reading --------------------------------------------------------------------------------

export function itemById(id: string | null | undefined): Item | undefined {
  if (!id) return undefined
  return getProject().manifest?.items.find((i) => i.id === id)
}

export function childrenOf(items: Item[], parent: string | null, includeTrashed = false): Item[] {
  return items.filter((i) => i.parent === parent && (includeTrashed || !i.trashed))
}

/** An item and everything inside it, folders first. */
export function descendants(items: Item[], id: string): Item[] {
  const out: Item[] = []
  const walk = (pid: string) => {
    for (const c of items) {
      if (c.parent === pid) {
        out.push(c)
        if (c.type === 'folder') walk(c.id)
      }
    }
  }
  walk(id)
  return out
}

/** Whether an item is in the Trash, itself or through a folder it is in. */
export function isTrashed(items: Item[], item: Item): boolean {
  let cur: Item | undefined = item
  const seen = new Set<string>()
  while (cur && !seen.has(cur.id)) {
    if (cur.trashed) return true
    seen.add(cur.id)
    cur = cur.parent ? items.find((i) => i.id === cur!.parent) : undefined
  }
  return false
}

/** Folder names from the top of the project down to the item's folder. */
export function folderPath(items: Item[], item: Item): string[] {
  const names: string[] = []
  let cur = item.parent ? items.find((i) => i.id === item.parent) : undefined
  const seen = new Set<string>()
  while (cur && !seen.has(cur.id)) {
    names.unshift(cur.name)
    seen.add(cur.id)
    cur = cur.parent ? items.find((i) => i.id === cur!.parent) : undefined
  }
  return names
}

export function notesOf(itemId: string | null | undefined): NotesDoc | undefined {
  return itemId ? getProject().notes[itemId] : undefined
}

export function emptyNotes(itemId: string): NotesDoc {
  return { format: 'FreedomResearchNotes/notes', version: 1, item: itemId, entries: [] }
}

// -- changing --------------------------------------------------------------------------------

/** Changes the manifest. Everything that changes the tree goes through here. */
export function editManifest(fn: (m: Manifest) => Manifest) {
  useProject.setState((s) => {
    if (!s.manifest) return s
    return { manifest: fn(s.manifest), dirty: { ...s.dirty, [MANIFEST_KEY]: true }, saveState: 'unsaved' }
  })
}

export function editItem(id: string, fn: (item: Item) => Item) {
  editManifest((m) => ({ ...m, items: m.items.map((i) => (i.id === id ? fn(i) : i)) }))
}

/** Changes the notes of one source. */
export function editNotes(itemId: string, fn: (doc: NotesDoc) => NotesDoc) {
  useProject.setState((s) => {
    if (!s.manifest) return s
    const doc = fn(s.notes[itemId] ?? emptyNotes(itemId))
    return { notes: { ...s.notes, [itemId]: doc }, dirty: { ...s.dirty, [itemId]: true }, saveState: 'unsaved' }
  })
}

export function addEntry(itemId: string, entry: Entry) {
  editNotes(itemId, (doc) => ({ ...doc, entries: [...doc.entries, entry] }))
}

export function updateEntry(itemId: string, entryId: string, patch: Partial<Entry>) {
  editNotes(itemId, (doc) => ({
    ...doc,
    entries: doc.entries.map((e) => (e.id === entryId ? { ...e, ...patch, modified: nowIso() } : e)),
  }))
}

export function removeEntry(itemId: string, entryId: string): Entry | undefined {
  const removed = notesOf(itemId)?.entries.find((e) => e.id === entryId)
  editNotes(itemId, (doc) => ({ ...doc, entries: doc.entries.filter((e) => e.id !== entryId) }))
  return removed
}

/** Finds an entry anywhere in the project. */
export function findEntry(entryId: string): { item: Item; entry: Entry } | null {
  const { manifest, notes } = getProject()
  if (!manifest) return null
  for (const [itemId, doc] of Object.entries(notes)) {
    const entry = doc.entries.find((e) => e.id === entryId)
    if (entry) {
      const item = manifest.items.find((i) => i.id === itemId)
      if (item) return { item, entry }
    }
  }
  return null
}

// -- saving -----------------------------------------------------------------------------------

let chain: Promise<void> = Promise.resolve()

async function writeDirty(only?: string[]) {
  const s = getProject()
  if (!s.manifest) return
  const keys = Object.keys(s.dirty).filter((k) => !only || only.includes(k))
  if (!keys.length) return
  const taken: Record<string, true> = {}
  for (const k of keys) taken[k] = true
  useProject.setState((st) => {
    const rest = { ...st.dirty }
    for (const k of keys) delete rest[k]
    return { dirty: rest, saveState: 'saving' }
  })
  try {
    for (const key of keys) {
      if (key === MANIFEST_KEY) continue
      // Looked up now, not when the save began: a rename meanwhile moves the notes file.
      const item = getProject().manifest?.items.find((i) => i.id === key)
      const doc = getProject().notes[key]
      if (!item?.notesFile || !doc) continue
      await call('project:writeText', item.notesFile, JSON.stringify(doc, null, 1))
    }
    if (taken[MANIFEST_KEY]) {
      const written = { ...getProject().manifest!, modified: nowIso() }
      await call('project:saveManifest', written)
      // Only the time of the save is taken from what was written. Putting back the whole
      // manifest would undo whatever changed while it was being written, such as a rename,
      // a move or the details of an import; those changes stay, and the next save writes them.
      useProject.setState((st) => (st.manifest ? { manifest: { ...st.manifest, modified: written.modified } } : {}))
    }
    useProject.setState((st) => ({
      saveState: Object.keys(st.dirty).length ? 'unsaved' : 'saved',
      saveError: null,
      lastSaved: Date.now(),
    }))
  } catch (err) {
    // Put back what was not written, so the next save tries again.
    useProject.setState((st) => ({ dirty: { ...taken, ...st.dirty }, saveState: 'error', saveError: errorMessage(err) }))
    throw err
  }
}

/**
 * Writes what has changed: everything, or only the files named by `only`
 * (item ids, and MANIFEST_KEY for the project file). Saves run one after
 * another, never at once.
 */
export function saveNow(only?: string[]): Promise<void> {
  const next = chain.then(() => writeDirty(only))
  chain = next.catch(() => {})
  return next
}

/** Saves the project file, as every change to the tree does at once. */
export const saveTree = (...itemIds: string[]) => saveNow([MANIFEST_KEY, ...itemIds])

export const hasUnsaved = () => Object.keys(getProject().dirty).length > 0

export function resetProject() {
  useProject.setState({
    root: null,
    manifestPath: null,
    manifest: null,
    notes: {},
    dirty: {},
    saveState: 'saved',
    saveError: null,
    lastSaved: null,
  })
}
