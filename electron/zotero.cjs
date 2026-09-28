/**
 * Reading a Zotero library, to make a project from it or import part of it.
 *
 * Zotero keeps its library in one SQLite database, `zotero.sqlite`, in its
 * data directory, and the files it stores in `storage/<key>/`. The database is
 * copied to a temporary folder (with its journal, so an unfinished change in a
 * running Zotero is rolled back in the copy) and the copy is read with the
 * SQLite built into Node. Zotero's own files are only ever read, never
 * written, and Zotero may stay open while this runs.
 */
const { app } = require('electron')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const project = require('./project.cjs')

// -- finding the library ------------------------------------------------------------------

function profileDirs() {
  if (process.platform === 'win32') return [path.join(app.getPath('appData'), 'Zotero', 'Zotero', 'Profiles')]
  if (process.platform === 'darwin') return [path.join(os.homedir(), 'Library', 'Application Support', 'Zotero', 'Profiles')]
  return [path.join(os.homedir(), '.zotero', 'zotero')]
}

/** Zotero's own settings: a data directory moved from the default, and the base folder of linked files. */
function readPrefs() {
  const out = { dataDir: null, baseAttachmentPath: null }
  for (const dir of profileDirs()) {
    let profiles = []
    try {
      profiles = fs.readdirSync(dir)
    } catch {
      continue
    }
    for (const profile of profiles) {
      let text = ''
      try {
        text = fs.readFileSync(path.join(dir, profile, 'prefs.js'), 'utf8')
      } catch {
        continue
      }
      const pref = (name) => {
        const m = text.match(new RegExp(`user_pref\\("${name.replace(/\./g, '\\.')}",\\s*("(?:[^"\\\\]|\\\\.)*"|true|false|-?\\d+)\\);`))
        if (!m) return undefined
        try {
          return JSON.parse(m[1])
        } catch {
          return undefined
        }
      }
      if (pref('extensions.zotero.useDataDir') && pref('extensions.zotero.dataDir')) out.dataDir = pref('extensions.zotero.dataDir')
      if (pref('extensions.zotero.baseAttachmentPath')) out.baseAttachmentPath = pref('extensions.zotero.baseAttachmentPath')
      if (out.dataDir || out.baseAttachmentPath) return out
    }
  }
  return out
}

const hasDatabase = (dir) => !!dir && fs.existsSync(path.join(dir, 'zotero.sqlite'))

/** Where the Zotero library is: `{ dataDir, baseAttachmentPath }`, dataDir null if none was found. */
function detect() {
  const prefs = readPrefs()
  const candidates = [prefs.dataDir, path.join(os.homedir(), 'Zotero')]
  const dataDir = candidates.find(hasDatabase) ?? null
  return { dataDir, baseAttachmentPath: prefs.baseAttachmentPath }
}

// -- reading the database ------------------------------------------------------------------

async function openCopy(dataDir) {
  if (!hasDatabase(dataDir)) throw new Error('No Zotero library (zotero.sqlite) was found in that folder.')
  const { DatabaseSync } = require('node:sqlite')
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'frn-zotero-'))
  const src = path.join(dataDir, 'zotero.sqlite')
  const dest = path.join(tmp, 'zotero.sqlite')
  try {
    await fsp.copyFile(src, dest)
    for (const suffix of ['-journal', '-wal']) {
      if (fs.existsSync(src + suffix)) await fsp.copyFile(src + suffix, dest + suffix).catch(() => {})
    }
  } catch (err) {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {})
    throw new Error(`The Zotero library could not be read: ${err.message}`)
  }
  const db = new DatabaseSync(dest)
  const close = () => {
    try {
      db.close()
    } catch {
      /* already closed */
    }
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return { db, close }
}

function hasTable(db, name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?").get(name)
}

/** Ids from a table, when the table exists in this Zotero version. */
function idSet(db, sql, table) {
  if (!hasTable(db, table)) return new Set()
  return new Set(db.prepare(sql).all().map((r) => Object.values(r)[0]))
}

function libraries(db) {
  const groups = hasTable(db, 'groups') ? db.prepare('SELECT libraryID, name FROM groups').all() : []
  const names = new Map(groups.map((g) => [g.libraryID, g.name]))
  return db
    .prepare('SELECT libraryID, type FROM libraries ORDER BY libraryID')
    .all()
    .filter((l) => l.type === 'user' || l.type === 'group')
    .map((l) => ({ id: l.libraryID, type: l.type, name: l.type === 'user' ? 'My Library' : names.get(l.libraryID) ?? `Group ${l.libraryID}` }))
}

function collections(db, deletedCollections) {
  return db
    .prepare('SELECT collectionID AS id, collectionName AS name, parentCollectionID AS parent, libraryID AS library, key FROM collections')
    .all()
    .filter((c) => !deletedCollections.has(c.id))
}

/** The libraries and their collections, with how many items each holds, for choosing what to import. */
async function listLibrary(dataDir) {
  const { db, close } = await openCopy(dataDir)
  try {
    const deleted = idSet(db, 'SELECT itemID FROM deletedItems', 'deletedItems')
    const deletedCollections = idSet(db, 'SELECT collectionID FROM deletedCollections', 'deletedCollections')
    const typeTable = hasTable(db, 'itemTypesCombined') ? 'itemTypesCombined' : 'itemTypes'
    const skipTypes = new Set(db.prepare(`SELECT itemTypeID FROM ${typeTable} WHERE typeName IN ('note', 'annotation')`).all().map((r) => r.itemTypeID))
    const items = db.prepare('SELECT itemID, itemTypeID, libraryID FROM items').all()
    const topItems = new Set(items.filter((i) => !deleted.has(i.itemID) && !skipTypes.has(i.itemTypeID)).map((i) => i.itemID))
    const childAttachments = new Set(db.prepare('SELECT itemID FROM itemAttachments WHERE parentItemID IS NOT NULL').all().map((r) => r.itemID))
    const counts = new Map()
    for (const row of db.prepare('SELECT collectionID, itemID FROM collectionItems').all()) {
      if (topItems.has(row.itemID) && !childAttachments.has(row.itemID)) counts.set(row.collectionID, (counts.get(row.collectionID) ?? 0) + 1)
    }
    const libraryCounts = new Map()
    for (const i of items) {
      if (topItems.has(i.itemID) && !childAttachments.has(i.itemID)) libraryCounts.set(i.libraryID, (libraryCounts.get(i.libraryID) ?? 0) + 1)
    }
    return {
      libraries: libraries(db).map((l) => ({ ...l, count: libraryCounts.get(l.id) ?? 0 })),
      collections: collections(db, deletedCollections).map((c) => ({ ...c, count: counts.get(c.id) ?? 0 })),
    }
  } finally {
    close()
  }
}

// -- reading the items ------------------------------------------------------------------------

const LINK_IMPORTED_FILE = 0
const LINK_IMPORTED_URL = 1
const LINK_LINKED_FILE = 2
const LINK_LINKED_URL = 3

/** Where an attachment's file is on disk, or null for a web link. */
function attachmentFile(att, dataDir, basePath) {
  const p = att.path || ''
  if (att.linkMode === LINK_IMPORTED_FILE || att.linkMode === LINK_IMPORTED_URL) {
    if (!p) return null
    return path.join(dataDir, 'storage', att.key, p.startsWith('storage:') ? p.slice('storage:'.length) : p)
  }
  if (att.linkMode === LINK_LINKED_FILE) {
    if (p.startsWith('attachments:')) return basePath ? path.join(basePath, p.slice('attachments:'.length)) : null
    return p || null
  }
  return null
}

/** A Zotero date, stored as "2021-03-15 March 15, 2021" or "2021-00-00 2021", as ISO. */
const zoteroTime = (s) => (s ? `${String(s).replace(' ', 'T')}Z` : null)

/**
 * Everything to import from a library, or from one collection (with its
 * sub-collections if asked): the collections as folders, and each item with
 * its details, files, notes and the annotations made on its PDFs in Zotero.
 */
async function readLibrary({ dataDir, libraryID, collectionID, subcollections }) {
  const { baseAttachmentPath } = detect()
  const { db, close } = await openCopy(dataDir)
  try {
    const deleted = idSet(db, 'SELECT itemID FROM deletedItems', 'deletedItems')
    const deletedCollections = idSet(db, 'SELECT collectionID FROM deletedCollections', 'deletedCollections')
    const typeTable = hasTable(db, 'itemTypesCombined') ? 'itemTypesCombined' : 'itemTypes'
    const fieldTable = hasTable(db, 'fieldsCombined') ? 'fieldsCombined' : 'fields'
    const typeName = new Map(db.prepare(`SELECT itemTypeID, typeName FROM ${typeTable}`).all().map((r) => [r.itemTypeID, r.typeName]))
    const fieldName = new Map(db.prepare(`SELECT fieldID, fieldName FROM ${fieldTable}`).all().map((r) => [r.fieldID, r.fieldName]))

    const items = new Map()
    for (const r of db.prepare('SELECT itemID, itemTypeID, libraryID, key, dateAdded, dateModified FROM items WHERE libraryID = ?').all(libraryID)) {
      if (!deleted.has(r.itemID)) items.set(r.itemID, { ...r, type: typeName.get(r.itemTypeID) })
    }

    // The collections in scope, in tree order.
    const all = collections(db, deletedCollections).filter((c) => c.library === libraryID)
    const children = (parent) => all.filter((c) => (c.parent ?? null) === parent).sort((a, b) => a.name.localeCompare(b.name))
    const folders = []
    const inScope = []
    const walk = (parent, folderParent) => {
      for (const c of children(parent)) {
        folders.push({ key: c.key, name: c.name, parent: folderParent })
        inScope.push({ id: c.id, key: c.key })
        walk(c.id, c.key)
      }
    }
    if (collectionID) {
      const top = all.find((c) => c.id === collectionID)
      if (!top) throw new Error('That collection is no longer in Zotero.')
      // The chosen collection is the top of the import; its sub-collections become folders.
      inScope.push({ id: top.id, key: null })
      if (subcollections) walk(top.id, null)
    } else {
      walk(null, null)
    }

    // An item in several collections goes into the most specific one: a
    // sub-collection is visited after its parent, so the last one visited wins.
    const folderOf = new Map()
    const membership = db.prepare('SELECT collectionID, itemID FROM collectionItems ORDER BY orderIndex').all()
    for (const scope of [...inScope].reverse()) {
      for (const m of membership) if (m.collectionID === scope.id && !folderOf.has(m.itemID)) folderOf.set(m.itemID, scope.key)
    }

    // Details, authors, tags.
    const data = new Map()
    for (const r of db.prepare('SELECT d.itemID, d.fieldID, v.value FROM itemData d JOIN itemDataValues v ON v.valueID = d.valueID').all()) {
      if (!items.has(r.itemID)) continue
      if (!data.has(r.itemID)) data.set(r.itemID, {})
      data.get(r.itemID)[fieldName.get(r.fieldID)] = r.value
    }
    const creators = new Map()
    for (const r of db
      .prepare(
        'SELECT ic.itemID, c.firstName, c.lastName, c.fieldMode, t.creatorType FROM itemCreators ic JOIN creators c ON c.creatorID = ic.creatorID JOIN creatorTypes t ON t.creatorTypeID = ic.creatorTypeID ORDER BY ic.itemID, ic.orderIndex',
      )
      .all()) {
      if (!items.has(r.itemID)) continue
      if (!creators.has(r.itemID)) creators.set(r.itemID, [])
      creators.get(r.itemID).push({ family: r.lastName || '', given: r.fieldMode === 1 ? '' : r.firstName || '', type: r.creatorType })
    }
    const tags = new Map()
    for (const r of db.prepare('SELECT it.itemID, t.name FROM itemTags it JOIN tags t ON t.tagID = it.tagID').all()) {
      if (!tags.has(r.itemID)) tags.set(r.itemID, [])
      tags.get(r.itemID).push(r.name)
    }

    // Attachments, notes and annotations, by the item they belong to.
    const attachmentsOf = new Map()
    const standalone = []
    for (const r of db.prepare('SELECT itemID, parentItemID, linkMode, contentType, path FROM itemAttachments').all()) {
      const it = items.get(r.itemID)
      if (!it) continue
      const file = attachmentFile({ ...r, key: it.key }, dataDir, baseAttachmentPath)
      const att = {
        id: r.itemID,
        key: it.key,
        contentType: r.contentType || '',
        linkMode: r.linkMode,
        title: data.get(r.itemID)?.title ?? '',
        url: data.get(r.itemID)?.url ?? '',
        file,
        exists: !!file && fs.existsSync(file),
        annotations: [],
      }
      if (r.parentItemID) {
        if (!attachmentsOf.has(r.parentItemID)) attachmentsOf.set(r.parentItemID, [])
        attachmentsOf.get(r.parentItemID).push(att)
      } else {
        standalone.push(att)
      }
    }
    const byAttachment = new Map([...attachmentsOf.values(), standalone].flat().map((a) => [a.id, a]))
    if (hasTable(db, 'itemAnnotations')) {
      for (const r of db.prepare('SELECT itemID, parentItemID, type, text, comment, color, pageLabel, sortIndex, position FROM itemAnnotations ORDER BY sortIndex').all()) {
        const att = byAttachment.get(r.parentItemID)
        const it = items.get(r.itemID)
        if (!att || !it) continue
        let position = null
        try {
          position = JSON.parse(r.position)
        } catch {
          position = null
        }
        att.annotations.push({
          key: it.key,
          type: r.type,
          text: r.text || '',
          comment: r.comment || '',
          color: r.color || '#ffd400',
          pageLabel: r.pageLabel || '',
          position,
          tags: tags.get(r.itemID) ?? [],
          added: zoteroTime(it.dateAdded),
          modified: zoteroTime(it.dateModified),
        })
      }
    }
    const notesOf = new Map()
    const standaloneNotes = []
    for (const r of db.prepare('SELECT itemID, parentItemID, note, title FROM itemNotes').all()) {
      const it = items.get(r.itemID)
      if (!it || !r.note) continue
      const note = { key: it.key, html: r.note, title: r.title || '', added: zoteroTime(it.dateAdded), modified: zoteroTime(it.dateModified) }
      if (r.parentItemID) {
        if (!notesOf.has(r.parentItemID)) notesOf.set(r.parentItemID, [])
        notesOf.get(r.parentItemID).push(note)
      } else {
        standaloneNotes.push({ ...note, id: r.itemID })
      }
    }

    // The items in scope.
    const wanted = (id) => (collectionID ? folderOf.has(id) : true)
    const out = []
    for (const it of items.values()) {
      if (it.type === 'attachment' || it.type === 'note' || it.type === 'annotation' || !wanted(it.itemID)) continue
      out.push({
        key: it.key,
        type: it.type,
        fields: data.get(it.itemID) ?? {},
        creators: creators.get(it.itemID) ?? [],
        tags: tags.get(it.itemID) ?? [],
        folder: folderOf.get(it.itemID) ?? null,
        added: zoteroTime(it.dateAdded),
        attachments: attachmentsOf.get(it.itemID) ?? [],
        notes: notesOf.get(it.itemID) ?? [],
      })
    }
    // Files and notes that stand alone in Zotero become sources of their own.
    for (const att of standalone) {
      const it = items.get(att.id)
      if (!wanted(att.id)) continue
      out.push({ key: att.key, type: 'attachment', fields: { title: att.title || path.basename(att.file || 'Attachment') }, creators: [], tags: tags.get(att.id) ?? [], folder: folderOf.get(att.id) ?? null, added: zoteroTime(it?.dateAdded), attachments: [att], notes: [] })
    }
    for (const note of standaloneNotes) {
      if (!wanted(note.id)) continue
      out.push({ key: note.key, type: 'note', fields: { title: note.title || 'Note' }, creators: [], tags: tags.get(note.id) ?? [], folder: folderOf.get(note.id) ?? null, added: note.added, attachments: [], notes: [note] })
    }
    return { folders, items: out }
  } finally {
    close()
  }
}

function wireZotero(ipcMain) {
  project.handle(ipcMain, 'zotero:detect', async () => detect())
  project.handle(ipcMain, 'zotero:list', async (_e, dataDir) => listLibrary(dataDir))
  project.handle(ipcMain, 'zotero:read', async (_e, options) => readLibrary(options))
}

module.exports = { wireZotero, detect, listLibrary, readLibrary }
