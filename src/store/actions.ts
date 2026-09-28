/**
 * What the user does to a project: open, create, save and close it, organise
 * its tree, import sources and fill in their details, and add or remove notes.
 * Menus, the ribbon, the tree and the keyboard all call these.
 */
import type { Entry, ImportResult, Item, Manifest, NotesDoc, OpenedProject, Settings, SourceMeta } from '../types'
import { call } from '../lib/api'
import { errorMessage, newId, nowIso, plural } from '../lib/util'
import { citeAuthors, displayTitle, parseAuthors } from '../lib/citation'
import { closePdf, detectDetails, openPdf } from '../lib/pdf'
import { decodeHtml, htmlDetails } from '../lib/html'
import { forgetTexts, readPdfText, rememberText, startIndexing } from '../lib/search'
import { viewerBus } from '../lib/viewerBus'
import {
  MANIFEST_KEY,
  addEntry,
  editItem,
  editManifest,
  editNotes,
  emptyNotes,
  findEntry,
  getProject,
  hasUnsaved,
  isTrashed,
  itemById,
  notesOf,
  removeEntry,
  resetProject,
  saveNow,
  saveTree,
  useProject,
} from './project'
import { DEFAULT_LAYOUT, ask, requestFocus, toast, ui, useUi } from './ui'

const FALLBACK_SETTINGS: Settings = {
  theme: 'system',
  autoSave: true,
  openLastProject: true,
  lastProject: null,
  recent: [],
  layout: null,
  highlightColor: 'yellow',
  focusCommentOnAdd: true,
  dehyphenate: true,
  doiLookup: true,
  renameImports: true,
  authorName: '',
  darkPages: false,
  citationStyle: 'apa',
}

export async function loadSettings() {
  let settings = FALLBACK_SETTINGS
  try {
    settings = { ...FALLBACK_SETTINGS, ...(await call<Settings>('settings:get')) }
  } catch {
    /* a plain browser: defaults */
  }
  useUi.setState({ settings, layout: { ...DEFAULT_LAYOUT, ...(settings.layout ?? {}) }, color: settings.highlightColor ?? 'yellow' })
}

// -- small helpers ---------------------------------------------------------------------------------

const dirOf = (rel: string) => rel.slice(0, rel.lastIndexOf('/'))
const baseOf = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1)
const stemOf = (rel: string) => baseOf(rel).replace(/\.[^.]+$/, '')

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function storageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private window or no storage */
  }
}

function requireProject(): Manifest | null {
  const m = getProject().manifest
  if (!m) toast('Open or create a project first.')
  return m
}

export function updateTitle() {
  const m = getProject().manifest
  const title = m ? `${m.name} - FreedomResearchNotes` : 'FreedomResearchNotes'
  document.title = title
  window.frn?.setTitle(title)
}

/** The folder new things go into: the selected folder, or the folder of the selected source. */
export function targetFolder(): string | null {
  const m = getProject().manifest
  if (!m) return null
  const { selection, openItemId } = ui()
  const id = selection[selection.length - 1] ?? openItemId
  const item = m.items.find((i) => i.id === id)
  if (!item || isTrashed(m.items, item)) return null
  return item.type === 'folder' ? item.id : item.parent
}

// -- the tree's open folders -------------------------------------------------------------------------

const expandedKey = () => `frn.tree.${getProject().manifest?.id ?? ''}`

export function setExpanded(id: string | null, open: boolean) {
  if (!id) return
  const expanded = { ...ui().expanded, [id]: open }
  if (!open) delete expanded[id]
  useUi.setState({ expanded })
  storageSet(expandedKey(), JSON.stringify(expanded))
}

/** Opens every folder above an item, so it can be seen in the tree. */
export function revealInTree(id: string) {
  const m = getProject().manifest
  if (!m) return
  const expanded = { ...ui().expanded }
  let cur = m.items.find((i) => i.id === id)
  while (cur?.parent) {
    expanded[cur.parent] = true
    cur = m.items.find((i) => i.id === cur!.parent)
  }
  useUi.setState({ expanded })
  storageSet(expandedKey(), JSON.stringify(expanded))
}

// -- opening, creating and closing ---------------------------------------------------------------

function normalizeManifest(m: Manifest): Manifest {
  const items = (Array.isArray(m.items) ? m.items : []).filter((i) => i && typeof i.id === 'string' && typeof i.type === 'string')
  const ids = new Set(items.map((i) => i.id))
  const byId = new Map(items.map((i) => [i.id, i]))
  const fixed = items.map((i) => {
    let parent = i.parent && ids.has(i.parent) ? i.parent : null
    // A folder that ends up inside itself is put back at the top.
    const seen = new Set([i.id])
    for (let p = parent; p; p = byId.get(p)?.parent ?? null) {
      if (seen.has(p) || byId.get(p)?.type !== 'folder') {
        parent = null
        break
      }
      seen.add(p)
    }
    return { ...i, parent }
  })
  return { ...m, description: m.description ?? '', colorLabels: m.colorLabels ?? {}, items: fixed }
}

function normalizeNotes(doc: NotesDoc | null | undefined, itemId: string): NotesDoc {
  if (!doc || !Array.isArray(doc.entries)) return emptyNotes(itemId)
  return {
    ...emptyNotes(itemId),
    ...doc,
    item: itemId,
    entries: doc.entries
      .filter((e) => e && typeof e.id === 'string')
      .map((e) => ({ ...e, tags: Array.isArray(e.tags) ? e.tags : [], comment: e.comment ?? '', color: e.color ?? 'yellow' })),
  }
}

function applyOpened(o: OpenedProject) {
  const manifest = normalizeManifest(o.manifest)
  const notes: Record<string, NotesDoc> = {}
  for (const item of manifest.items) {
    if (item.type === 'folder') continue
    notes[item.id] = normalizeNotes(item.notesFile ? o.notes[item.notesFile] : null, item.id)
  }
  resetProject()
  useProject.setState({ root: o.root, manifestPath: o.manifestPath, manifest, notes, lastSaved: Date.now() })
  let expanded: Record<string, boolean> = {}
  const stored = storageGet(`frn.tree.${manifest.id}`)
  try {
    // Opened here for the first time, its top-level folders are shown open.
    expanded = stored ? JSON.parse(stored) : Object.fromEntries(manifest.items.filter((i) => i.type === 'folder' && !i.parent && !i.trashed).map((i) => [i.id, true]))
  } catch {
    expanded = {}
  }
  const last = storageGet(`frn.last.${manifest.id}`)
  const lastItem = manifest.items.find((i) => i.id === last && !isTrashed(manifest.items, i))
  useUi.setState({
    expanded,
    selection: lastItem ? [lastItem.id] : [],
    anchor: lastItem?.id ?? null,
    openItemId: lastItem?.id ?? null,
    activeEntryId: null,
    renaming: null,
    navRequest: null,
    focusRequest: null,
    tool: 'select',
  })
  forgetTexts()
  startIndexing()
  updateTitle()
  void ensureNotesFiles()
  void scanForNewFiles()
}

/** Remembers the source that was open, so the project opens on it next time. */
export function rememberOpenItem(id: string | null) {
  const m = getProject().manifest
  if (m && id) storageSet(`frn.last.${m.id}`, id)
}

/** Saves or asks about unsaved work, then closes the project. False when the user cancels. */
export async function closeProject(): Promise<boolean> {
  const { manifest } = getProject()
  if (!manifest) return true
  if (hasUnsaved()) {
    if (ui().settings?.autoSave !== false) {
      try {
        await saveNow()
      } catch (err) {
        const r = await ask({
          title: 'The project could not be saved',
          message: errorMessage(err),
          buttons: ['Close Without Saving', 'Cancel'],
          danger: 0,
          cancel: 1,
        })
        if (r !== 0) return false
      }
    } else {
      const r = await ask({
        title: 'Save changes?',
        message: `Do you want to save the changes to “${manifest.name}”?`,
        detail: 'Your notes will be lost if you do not save them.',
        buttons: ['Save', 'Don’t Save', 'Cancel'],
        cancel: 2,
      })
      if (r === 2 || r < 0) return false
      if (r === 0) {
        try {
          await saveNow()
        } catch (err) {
          toast(`The project could not be saved: ${errorMessage(err)}`, { tone: 'error' })
          return false
        }
      }
    }
  }
  await call('project:close').catch(() => {})
  resetProject()
  forgetTexts()
  useUi.setState({ selection: [], anchor: null, openItemId: null, activeEntryId: null, renaming: null, expanded: {}, navRequest: null, focusRequest: null, findOpen: false })
  updateTitle()
  return true
}

/** Opens a project file, or asks for one. */
export async function openProject(file?: string): Promise<boolean> {
  let target = file
  if (!target) {
    try {
      target = (await call<string | null>('project:pickOpen')) ?? undefined
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' })
      return false
    }
    if (!target) return false
  }
  if (getProject().manifestPath === target) return true
  if (!(await closeProject())) return false
  useUi.setState({ busy: 'Opening the project…' })
  try {
    applyOpened(await call<OpenedProject>('project:open', target))
    await refreshSettings()
    return true
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
    return false
  } finally {
    useUi.setState({ busy: null })
  }
}

export async function createProject(parent: string, name: string, quiet = false): Promise<boolean> {
  if (!(await closeProject())) return false
  try {
    const opened = await call<OpenedProject>('project:create', { parent, name })
    applyOpened(opened)
    await refreshSettings()
    if (!quiet) toast(`Project “${opened.manifest.name}” created. Import a PDF to begin.`, { tone: 'success' })
    return true
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
    return false
  }
}

async function refreshSettings() {
  try {
    const settings = await call<Settings>('settings:get')
    useUi.setState((s) => ({ settings: { ...(s.settings ?? FALLBACK_SETTINGS), ...settings } }))
  } catch {
    /* no bridge */
  }
}

export async function saveProject() {
  if (!requireProject()) return
  try {
    await saveNow()
    toast('Saved', { tone: 'success', ms: 1500 })
  } catch (err) {
    toast(`The project could not be saved: ${errorMessage(err)}`, { tone: 'error' })
  }
}

/** Copies the whole project to a new folder and opens the copy. */
export async function saveProjectAs(parent: string, name: string) {
  if (!requireProject()) return false
  try {
    await saveNow()
    const file = await call<string>('project:saveAs', { parent, name })
    const opened = await openProject(file)
    if (opened) toast('The project was saved as a copy, and the copy is now open.', { tone: 'success' })
    return opened
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
    return false
  }
}

export async function openSampleProject() {
  try {
    const file = await call<string>('app:sampleProject')
    if (!(await openProject(file))) return
    // The sample opens on its paper, with the notes beside it.
    const paper = getProject().manifest?.items.find((i) => i.type === 'pdf' && !i.trashed)
    if (paper && !ui().openItemId) selectItem(paper.id)
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
  }
}

/** Gives every source a notes file, for projects made by an older version or by hand. */
async function ensureNotesFiles() {
  const m = getProject().manifest
  if (!m) return
  let changed = false
  for (const item of m.items) {
    if (item.type === 'folder' || item.notesFile) continue
    try {
      const notesFile = await reserveNotesFile(item.name, item.id)
      editItem(item.id, (i) => ({ ...i, notesFile }))
      changed = true
    } catch {
      /* tried again next time */
    }
  }
  if (changed) await saveTree().catch(() => {})
}

// -- files found in the project folder that the project does not know about ----------------------

const KIND_BY_EXT: Record<string, Item['type']> = {
  pdf: 'pdf',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  svg: 'image',
  avif: 'image',
}

async function scanForNewFiles() {
  const m = getProject().manifest
  if (!m) return
  let files: string[] = []
  try {
    files = await call<string[]>('project:listSourceFiles')
  } catch {
    return
  }
  const known = new Set(m.items.filter((i) => i.file).map((i) => i.file!.toLowerCase()))
  const pageFolders = new Set(m.items.filter((i) => i.type === 'html' && i.file).map((i) => dirOf(i.file!).toLowerCase()))
  const extra = files.filter((f) => {
    const lower = f.toLowerCase()
    if (known.has(lower)) return false
    const parts = lower.split('/')
    return !(parts[0] === 'web' && parts.length > 2 && pageFolders.has(dirOf(lower)))
  })
  if (!extra.length) return
  toast(`${plural(extra.length, 'file')} in the project folder ${extra.length === 1 ? 'is' : 'are'} not in the project yet.`, {
    action: { label: 'Add', run: () => void addFilesInPlace(extra) },
    ms: 12000,
  })
}

/** Adds files that are already inside the project folder, without copying them. */
export async function addFilesInPlace(rels: string[], parent: string | null = null) {
  const added: Item[] = []
  for (const rel of rels) {
    const type = KIND_BY_EXT[rel.split('.').pop()?.toLowerCase() ?? '']
    if (!type) continue
    try {
      const [sha1, stat] = await Promise.all([call<string>('project:hash', rel), call<{ size: number }>('project:stat', rel)])
      const id = newId()
      // A web page lives in a folder named after it.
      const name = type === 'html' && rel.split('/').length > 2 ? baseOf(dirOf(rel)) : stemOf(rel)
      const item: Item = { id, type, name, parent, file: rel, sha1, size: stat.size, added: nowIso(), meta: {} }
      item.notesFile = await reserveNotesFile(name, id)
      addItems([item])
      added.push(item)
    } catch {
      /* skip files that cannot be read */
    }
  }
  await saveTree()
  if (added.length) toast(`Added ${plural(added.length, 'file')} to the project`, { tone: 'success' })
  void fillDetailsFor(added.map((i) => i.id))
  startIndexing()
}

// -- the tree --------------------------------------------------------------------------------------

export function addItems(items: Item[]) {
  editManifest((m) => ({ ...m, items: [...m.items, ...items] }))
}

function siblingNames(parent: string | null): Set<string> {
  const m = getProject().manifest
  return new Set((m?.items ?? []).filter((i) => i.parent === parent && !i.trashed).map((i) => i.name.toLowerCase()))
}

export function uniqueName(parent: string | null, base: string): string {
  const taken = siblingNames(parent)
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
}

/** Reserves a notes file for a new source and writes it, empty. */
export async function reserveNotesFile(name: string, itemId: string, page?: string): Promise<string> {
  const rel = await call<string>('project:reservePath', { dir: 'notes', name, ext: '.json' })
  const doc = emptyNotes(itemId)
  if (page !== undefined) doc.page = page
  await call('project:writeText', rel, JSON.stringify(doc, null, 1))
  useProject.setState((s) => ({ notes: { ...s.notes, [itemId]: s.notes[itemId] ?? doc } }))
  return rel
}

export function selectItem(id: string | null, open = true) {
  useUi.setState((s) => ({
    selection: id ? [id] : [],
    anchor: id,
    openItemId: open && id ? id : s.openItemId,
  }))
  if (id) revealInTree(id)
}

export function newFolder(parent: string | null = targetFolder()) {
  if (!requireProject()) return
  const item: Item = { id: newId(), type: 'folder', name: uniqueName(parent, 'New Folder'), parent, added: nowIso() }
  addItems([item])
  setExpanded(parent, true)
  useUi.setState({ selection: [item.id], anchor: item.id, renaming: item.id })
  void saveTree()
}

/** A note page: notes of your own, not taken from any document. */
export async function newNotePage(parent: string | null = targetFolder()) {
  if (!requireProject()) return
  const id = newId()
  const name = uniqueName(parent, 'Untitled Note')
  try {
    const notesFile = await reserveNotesFile(name, id, '')
    addItems([{ id, type: 'note', name, parent, notesFile, added: nowIso(), meta: {} }])
    setExpanded(parent, true)
    useUi.setState({ selection: [id], anchor: id, openItemId: id, renaming: id })
    await saveTree()
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
  }
}

/** Where the pictures of a source's passages are kept. */
export function shotsDir(item: Item): string {
  const stem = item.notesFile ? stemOf(item.notesFile) : item.name
  if (stem.length <= 40) return `screenshots/${stem}`
  // Kept short, as Windows cannot show a picture whose whole path is longer
  // than 260 characters: the first words, and part of the id to keep it unique.
  const cut = stem.slice(0, 32)
  const words = cut.lastIndexOf(' ') > 16 ? cut.slice(0, cut.lastIndexOf(' ')) : cut
  return `screenshots/${words.replace(/[\s.,-]+$/, '')} ${item.id.slice(0, 6)}`
}

export async function renameItem(id: string, raw: string) {
  const name = raw.replace(/\s+/g, ' ').trim()
  const item = itemById(id)
  useUi.setState({ renaming: null })
  if (!item || !name || name === item.name) return
  editItem(id, (i) => ({ ...i, name }))
  if (item.type !== 'folder') {
    // The files follow the name, so the project folder reads the way the tree does.
    try {
      let file = item.file
      if (file) {
        if (item.type === 'html') file = `${await call<string>('project:renamePath', { rel: dirOf(file), name })}/${baseOf(file)}`
        else file = await call<string>('project:renamePath', { rel: file, name })
      }
      const oldShots = shotsDir(item)
      const notesFile = item.notesFile ? await call<string>('project:renamePath', { rel: item.notesFile, name }) : item.notesFile
      // The pictures' folder follows the notes file's new name, as shotsDir() makes it.
      const wanted = shotsDir({ ...item, notesFile })
      const newShots = wanted === oldShots ? oldShots : await call<string>('project:renamePath', { rel: oldShots, name: wanted.slice('screenshots/'.length) })
      editItem(id, (i) => ({ ...i, file, notesFile }))
      if (newShots !== oldShots) {
        editNotes(id, (d) => ({
          ...d,
          entries: d.entries.map((e) => (e.screenshot?.startsWith(`${oldShots}/`) ? { ...e, screenshot: newShots + e.screenshot.slice(oldShots.length) } : e)),
        }))
      }
      await saveTree(id)
      return
    } catch (err) {
      toast(`The name changed, but the file could not be renamed: ${errorMessage(err)}`, { tone: 'error' })
    }
  }
  await saveTree().catch(() => {})
}

function ancestorsOf(items: Item[], item: Item): string[] {
  const out: string[] = []
  let cur = item.parent ? items.find((i) => i.id === item.parent) : undefined
  while (cur && !out.includes(cur.id)) {
    out.push(cur.id)
    cur = cur.parent ? items.find((i) => i.id === cur!.parent) : undefined
  }
  return out
}

/** The items of a selection that are not inside another selected folder. */
function topmost(items: Item[], ids: string[]): Item[] {
  const set = new Set(ids)
  return items.filter((i) => set.has(i.id) && !ancestorsOf(items, i).some((a) => set.has(a)))
}

/**
 * Moves items into `parent`, before `beforeId` among its contents or at the
 * end. Items dragged out of the Trash are restored on the way.
 */
export function moveItems(ids: string[], parent: string | null, beforeId: string | null) {
  const m = getProject().manifest
  if (!m) return
  const target = parent ? m.items.find((i) => i.id === parent) : null
  if (parent && target?.type !== 'folder') return
  const moving = topmost(m.items, ids).filter((i) => i.id !== parent && !(target && ancestorsOf(m.items, target).includes(i.id)))
  if (!moving.length) return
  const movingIds = new Set(moving.map((i) => i.id))
  editManifest((man) => {
    const rest = man.items.filter((i) => !movingIds.has(i.id))
    const moved = man.items.filter((i) => movingIds.has(i.id)).map((i) => ({ ...i, parent, trashed: undefined }))
    const at = beforeId && !movingIds.has(beforeId) ? rest.findIndex((i) => i.id === beforeId) : -1
    if (at < 0) rest.push(...moved)
    else rest.splice(at, 0, ...moved)
    return { ...man, items: rest }
  })
  setExpanded(parent, true)
  void saveTree()
}

/** Sorts a folder's contents: folders first, then by name. */
export function sortFolder(parent: string | null) {
  editManifest((m) => {
    const kids = m.items.filter((i) => i.parent === parent)
    const sorted = [...kids].sort((a, b) => {
      if ((a.type === 'folder') !== (b.type === 'folder')) return a.type === 'folder' ? -1 : 1
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    })
    let k = 0
    return { ...m, items: m.items.map((i) => (i.parent === parent ? sorted[k++] : i)) }
  })
  void saveTree()
}

export function trashItems(ids: string[]) {
  const m = getProject().manifest
  if (!m || !ids.length) return
  const roots = topmost(m.items, ids).filter((i) => !i.trashed)
  if (!roots.length) return
  const rootIds = new Set(roots.map((i) => i.id))
  const when = nowIso()
  editManifest((man) => ({ ...man, items: man.items.map((i) => (rootIds.has(i.id) ? { ...i, trashed: when } : i)) }))
  const after = getProject().manifest!
  const open = itemById(ui().openItemId)
  useUi.setState({
    selection: [],
    openItemId: open && isTrashed(after.items, open) ? null : ui().openItemId,
  })
  const label = roots.length === 1 ? `“${roots[0].name}”` : plural(roots.length, 'item')
  toast(`Moved ${label} to the Trash`, { action: { label: 'Undo', run: () => restoreItems([...rootIds]) } })
  void saveTree()
}

export function restoreItems(ids: string[]) {
  const m = getProject().manifest
  if (!m) return
  const set = new Set(ids)
  editManifest((man) => ({
    ...man,
    items: man.items.map((i) => {
      if (!set.has(i.id)) return i
      const parent = i.parent ? man.items.find((p) => p.id === i.parent) : null
      const parentOk = !!parent && !isTrashed(man.items, parent)
      return { ...i, trashed: undefined, parent: parentOk ? i.parent : null }
    }),
  }))
  void saveTree()
}

/** Deletes items from the Trash for good; their files go to the computer's Recycle Bin. */
export async function deleteForever(ids?: string[]) {
  const m = getProject().manifest
  if (!m) return
  const roots = ids ? topmost(m.items, ids) : m.items.filter((i) => i.trashed)
  const all = new Map<string, Item>()
  const collect = (item: Item) => {
    all.set(item.id, item)
    for (const c of m.items) if (c.parent === item.id) collect(c)
  }
  roots.forEach(collect)
  if (!all.size) {
    toast('The Trash is empty.')
    return
  }
  const r = await ask({
    title: ids ? 'Delete for good?' : 'Empty the Trash?',
    message: `${plural(all.size, 'item')} and ${all.size === 1 ? 'its' : 'their'} notes will be deleted.`,
    detail: 'The files are moved to your computer’s Recycle Bin, and cannot be brought back from inside the project.',
    buttons: ['Delete', 'Cancel'],
    danger: 0,
    cancel: 1,
  })
  if (r !== 0) return
  const paths: string[] = []
  for (const item of all.values()) {
    if (item.file) paths.push(item.type === 'html' ? dirOf(item.file) : item.file)
    if (item.notesFile) paths.push(item.notesFile)
    if (item.type !== 'folder') paths.push(shotsDir(item))
  }
  try {
    await call('project:removePaths', paths)
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
  }
  editManifest((man) => ({ ...man, items: man.items.filter((i) => !all.has(i.id)) }))
  useProject.setState((s) => {
    const notes = { ...s.notes }
    const dirty = { ...s.dirty }
    for (const id of all.keys()) {
      delete notes[id]
      delete dirty[id]
    }
    return { notes, dirty }
  })
  if (all.has(ui().openItemId ?? '')) useUi.setState({ openItemId: null })
  useUi.setState({ selection: [] })
  await saveTree().catch(() => {})
  toast(`Deleted ${plural(all.size, 'item')}`)
}

// -- importing -------------------------------------------------------------------------------------

export async function pickImport(kind: 'pdf' | 'html' | 'image' | 'any', parent: string | null = targetFolder()) {
  if (!requireProject()) return
  try {
    const results = await call<ImportResult[] | null>('project:pickImport', kind)
    if (results) await addImported(results, parent)
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
  }
}

/** Imports files or folders from the computer, such as ones dropped on the window. */
export async function importPaths(paths: string[], parent: string | null = targetFolder()) {
  if (!requireProject() || !paths.length) return
  useUi.setState({ busy: `Importing ${plural(paths.length, 'item')}…` })
  try {
    await addImported(await call<ImportResult[]>('project:import', paths), parent)
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
  } finally {
    useUi.setState({ busy: null })
  }
}

async function addImported(results: ImportResult[], parent: string | null) {
  const added: Item[] = []
  const errors: string[] = []
  const dupes: string[] = []
  const walk = async (list: ImportResult[], parentId: string | null) => {
    for (const r of list) {
      if ('error' in r) {
        errors.push(r.error)
        continue
      }
      if (r.kind === 'folder') {
        const folder: Item = { id: newId(), type: 'folder', name: uniqueName(parentId, r.name), parent: parentId, added: nowIso() }
        addItems([folder])
        setExpanded(folder.id, true)
        await walk(r.children, folder.id)
        continue
      }
      const items = getProject().manifest?.items ?? []
      const dup = items.find((i) => i.sha1 === r.sha1 && !isTrashed(items, i))
      if (dup) {
        dupes.push(dup.name)
        await call('project:discard', r.file).catch(() => {})
        continue
      }
      const id = newId()
      const item: Item = { id, type: r.kind, name: r.name, parent: parentId, file: r.file, size: r.size, sha1: r.sha1, added: nowIso(), meta: {} }
      item.notesFile = await reserveNotesFile(r.name, id)
      addItems([item])
      added.push(item)
    }
  }
  await walk(results, parent)
  setExpanded(parent, true)
  await saveTree().catch((err) => toast(errorMessage(err), { tone: 'error' }))
  if (added.length === 1) selectItem(added[0].id)
  if (added.length) toast(`Imported ${added.length === 1 ? `“${added[0].name}”` : plural(added.length, 'file')}`, { tone: 'success' })
  if (dupes.length) toast(`Already in the project: ${dupes.slice(0, 2).join(', ')}${dupes.length > 2 ? ` and ${dupes.length - 2} more` : ''}`)
  if (errors.length) toast(errors[0] + (errors.length > 1 ? ` (and ${errors.length - 1} more)` : ''), { tone: 'error' })
  void fillDetailsFor(added.map((i) => i.id))
  startIndexing()
}

interface CaptureResult {
  file: string
  name: string
  title: string
  url: string
  accessed: string
  size: number
  sha1: string
  details?: { title?: string; authors?: string[]; author?: string; date?: string; journal?: string; site?: string; doi?: string; publisher?: string }
}

/** The citation details a page published about itself, as a journal or news site does. */
function detailsFromCapture(raw: CaptureResult['details']): SourceMeta {
  if (!raw) return {}
  const meta: SourceMeta = {}
  if (raw.title) meta.title = raw.title
  const authors = raw.authors?.length ? raw.authors.flatMap((a) => parseAuthors(a)) : raw.author ? parseAuthors(raw.author) : []
  if (authors.length && authors.length < 40) meta.authors = authors
  const year = raw.date?.match(/(19|20)\d{2}/)?.[0]
  if (year) meta.year = year
  if (raw.journal) {
    meta.kind = 'article'
    meta.publication = raw.journal
  } else if (raw.site) meta.publication = raw.site
  if (raw.doi) meta.doi = raw.doi
  if (raw.publisher) meta.publisher = raw.publisher
  return meta
}

/** Adds a website: captured as a PDF for the record, or kept as a link only. */
export async function addWebsite(url: string, title: string, capture: boolean, parent: string | null = targetFolder()) {
  if (!requireProject()) return false
  useUi.setState({ busy: capture ? 'Capturing the website… This can take up to a minute.' : null })
  try {
    const id = newId()
    let item: Item
    if (capture) {
      const r = await call<CaptureResult>('web:capture', url)
      const host = new URL(r.url).hostname.replace(/^www\./, '')
      const details = detailsFromCapture(r.details)
      const shown = title.trim() || details.title || r.title || r.name
      item = {
        id,
        type: 'web',
        name: shown,
        parent,
        file: r.file,
        size: r.size,
        sha1: r.sha1,
        added: nowIso(),
        meta: { kind: 'webpage', publication: host, ...stripEmpty(details), title: shown, url: r.url, accessed: r.accessed },
      }
    } else {
      const normal = await call<string>('web:normalise', url)
      const host = new URL(normal).hostname.replace(/^www\./, '')
      item = { id, type: 'web', name: title.trim() || host, parent, added: nowIso(), meta: { kind: 'webpage', title: title.trim() || host, url: normal, accessed: nowIso(), publication: host } }
    }
    item.notesFile = await reserveNotesFile(item.name, id)
    addItems([item])
    setExpanded(parent, true)
    await saveTree()
    selectItem(id)
    if (item.file) startIndexing()
    toast(capture ? 'The website was captured as a PDF, with its address and today’s date on every page.' : 'Website added', { tone: 'success' })
    return true
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
    return false
  } finally {
    useUi.setState({ busy: null })
  }
}

/** Captures a website item that was added as a link only. */
export async function captureWebItem(id: string) {
  const item = itemById(id)
  if (!item?.meta?.url) return
  useUi.setState({ busy: 'Capturing the website… This can take up to a minute.' })
  try {
    const r = await call<CaptureResult>('web:capture', item.meta.url)
    const details = detailsFromCapture(r.details)
    editItem(id, (i) => ({ ...i, file: r.file, size: r.size, sha1: r.sha1, meta: { ...stripEmpty(details), ...stripEmpty(i.meta ?? {}), url: r.url, accessed: r.accessed } }))
    await saveTree()
    startIndexing()
    toast('Captured', { tone: 'success' })
  } catch (err) {
    toast(errorMessage(err), { tone: 'error' })
  } finally {
    useUi.setState({ busy: null })
  }
}

// -- details of sources ----------------------------------------------------------------------------

export function stripEmpty<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {}
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue
    ;(out as Record<string, unknown>)[k] = v
  }
  return out
}

/** "Smith & Jones 2021 - Deep learning for…", for naming a paper by its details. */
export function nameFromDetails(meta: SourceMeta | undefined): string {
  if (!meta?.title) return ''
  let title = meta.title.replace(/\s+/g, ' ').trim()
  if (title.length > 70) title = `${title.slice(0, 70).replace(/\s+\S*$/, '')}…`
  const who = citeAuthors(meta.authors)
  const year = meta.year?.match(/\d{4}/)?.[0] ?? ''
  const lead = [who, year].filter(Boolean).join(' ')
  return lead ? `${lead} - ${title}` : title
}

async function fillDetails(id: string) {
  const item = itemById(id)
  if (!item?.file) return
  let found: SourceMeta = {}
  let certain = false
  try {
    const bytes = await call<Uint8Array>('project:readFile', item.file)
    if (item.type === 'html') {
      found = htmlDetails(decodeHtml(bytes))
      certain = !!(found.title && found.authors?.length && found.year && found.kind !== 'webpage')
    } else if (item.file.toLowerCase().endsWith('.pdf')) {
      const doc = await openPdf(bytes)
      try {
        found = await detectDetails(doc)
        rememberText(item, await readPdfText(doc))
      } finally {
        closePdf(doc)
      }
    } else {
      return
    }
  } catch {
    return
  }
  if (found.doi && ui().settings?.doiLookup !== false) {
    try {
      const online = await call<SourceMeta>('meta:lookupDoi', found.doi)
      found = { ...found, ...stripEmpty(online) }
      certain = !!online.title
    } catch {
      /* offline, or not a registered DOI */
    }
  }
  const now = itemById(id)
  if (!now) return
  // Details the user has already filled in are never replaced.
  const meta: SourceMeta = { ...stripEmpty(found), ...stripEmpty(now.meta ?? {}) }
  if (now.type === 'web') meta.kind = now.meta?.kind ?? 'webpage'
  editItem(id, (i) => ({ ...i, meta }))
  await saveTree().catch(() => {})
  if (certain && now.type === 'pdf' && ui().settings?.renameImports !== false) {
    const name = nameFromDetails(meta)
    if (name && name !== now.name) await renameItem(id, name)
  }
}

let detailsQueue: Promise<void> = Promise.resolve()

/** Reads the details of newly imported sources, one at a time, in the background. */
export function fillDetailsFor(ids: string[]) {
  for (const id of ids) detailsQueue = detailsQueue.then(() => fillDetails(id)).catch(() => {})
  return detailsQueue
}

export function updateMeta(id: string, meta: SourceMeta) {
  editItem(id, (i) => ({ ...i, meta: stripEmpty(meta) as SourceMeta }))
  void saveTree()
}

// -- notes -----------------------------------------------------------------------------------------

export function makeEntry(partial: Partial<Entry> & Pick<Entry, 'kind'>): Entry {
  const now = nowIso()
  return { id: newId(), comment: '', color: ui().color, highlight: false, listed: true, tags: [], created: now, modified: now, ...partial }
}

/** Saves the picture of a note's place in its source, and returns its path in the project. */
export async function saveScreenshot(item: Item, entry: Entry, png: Uint8Array): Promise<string> {
  const page = entry.anchor?.type === 'pdf' ? `p${String(entry.anchor.page).padStart(3, '0')}-` : ''
  const rel = await call<string>('project:reservePath', { dir: shotsDir(item), name: `${page}${entry.id}`, ext: '.png' })
  await call('project:writeFile', rel, png)
  return rel
}

/** A note of your own on the source that is open, attached to the page on screen. */
export async function addOwnNote(itemId: string | null = ui().openItemId) {
  const item = itemById(itemId)
  if (!item || item.type === 'folder') {
    toast('Open a document or a note page first, then add a note to it.')
    return
  }
  const viewer = viewerBus.get()
  const page = viewer && viewer.itemId === item.id ? viewer.currentPage?.() : undefined
  const pageLabel = page ? await viewer?.pageLabel?.(page).catch(() => undefined) : undefined
  const entry = makeEntry({ kind: 'note', anchor: page ? { type: 'pdf', page, pageLabel, rects: [] } : undefined })
  addEntry(item.id, entry)
  requestFocus(entry, true)
}

export function deleteEntry(itemId: string, entryId: string) {
  const doc = notesOf(itemId)
  const index = doc?.entries.findIndex((e) => e.id === entryId) ?? -1
  const removed = removeEntry(itemId, entryId)
  if (!removed) return
  if (ui().activeEntryId === entryId) useUi.setState({ activeEntryId: null })
  toast(removed.listed ? 'Note deleted' : 'Highlight removed', {
    action: {
      label: 'Undo',
      run: () =>
        editNotes(itemId, (d) => {
          const entries = [...d.entries]
          entries.splice(Math.max(0, Math.min(index, entries.length)), 0, removed)
          return { ...d, entries }
        }),
    },
  })
  if (removed.screenshot) {
    const shot = removed.screenshot
    setTimeout(() => {
      if (!findEntry(removed.id)) call('project:removePaths', [shot]).catch(() => {})
    }, 9000)
  }
}

/** The items shown when a folder is open: every source inside it, however deep. */
export function sourcesIn(folderId: string | null): Item[] {
  const m = getProject().manifest
  if (!m) return []
  const out: Item[] = []
  const walk = (pid: string | null) => {
    for (const i of m.items) {
      if (i.parent !== pid || i.trashed) continue
      if (i.type === 'folder') walk(i.id)
      else out.push(i)
    }
  }
  walk(folderId)
  return out
}

export function projectName(): string {
  return getProject().manifest?.name ?? ''
}

export { MANIFEST_KEY, displayTitle }
