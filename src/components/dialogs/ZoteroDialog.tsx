import { useEffect, useMemo, useState } from 'react'
import { CircleAlert, FolderOpen, Library, Loader2 } from 'lucide-react'
import { call, platform } from '../../lib/api'
import { errorMessage, plural } from '../../lib/util'
import { createProject } from '../../store/actions'
import { useProject } from '../../store/project'
import { closeDialog, toast, useUi } from '../../store/ui'
import { type ZoteroCollection, type ZoteroLibrary, type ZoteroLocation, type ZoteroSummary, importFromZotero } from '../../store/zotero'
import Modal from '../ui/Modal'

type Props = Record<string, unknown>

const sep = platform === 'win32' ? '\\' : '/'

interface Listing {
  libraries: ZoteroLibrary[]
  collections: ZoteroCollection[]
}

/** The collections of a library in tree order, each with its depth. */
function collectionRows(all: ZoteroCollection[], library: number): { c: ZoteroCollection; depth: number }[] {
  const mine = all.filter((c) => c.library === library)
  const ids = new Set(mine.map((c) => c.id))
  const byParent = new Map<number | null, ZoteroCollection[]>()
  for (const c of mine) {
    const p = c.parent !== null && ids.has(c.parent) ? c.parent : null
    byParent.set(p, [...(byParent.get(p) ?? []), c])
  }
  const out: { c: ZoteroCollection; depth: number }[] = []
  const walk = (parent: number | null, depth: number) => {
    const kids = (byParent.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    for (const c of kids) {
      out.push({ c, depth })
      walk(c.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

function Check({ checked, onChange, title, text, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: string; text: string; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-2.5 ${disabled ? 'opacity-50' : ''}`}>
      <input type="checkbox" className="mt-0.5 accent-teal-600" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-[12.5px] leading-snug">
        <span className="block font-medium">{title}</span>
        <span className="text-muted">{text}</span>
      </span>
    </label>
  )
}

/**
 * New Project from Zotero, and Insert > From Zotero: finds the Zotero library
 * on this computer (or in a folder the user points to), lets the user choose
 * a collection, and imports it with its PDFs, details, notes and highlights.
 */
export function ZoteroDialog({ props }: { props: Props }) {
  const mode = props.mode === 'into' ? 'into' : 'new'
  const parent = (props.parent as string | null | undefined) ?? null
  const hasProject = useProject((s) => !!s.manifest)

  const [dataDir, setDataDir] = useState<string | null>(null)
  const [detecting, setDetecting] = useState(true)
  const [listing, setListing] = useState<Listing | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [libraryID, setLibraryID] = useState<number | null>(null)
  const [collectionID, setCollectionID] = useState<number | null>(null)
  const [subcollections, setSubcollections] = useState(true)
  const [notes, setNotes] = useState(true)
  const [annotations, setAnnotations] = useState(true)
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [location, setLocation] = useState('')
  const [progress, setProgress] = useState<{ text: string; fraction?: number } | null>(null)
  const [summary, setSummary] = useState<ZoteroSummary | null>(null)
  const running = !!progress && !summary

  useEffect(() => {
    let live = true
    call<ZoteroLocation>('zotero:detect')
      .then((loc) => live && setDataDir(loc.dataDir))
      .catch(() => {})
      .finally(() => live && setDetecting(false))
    if (mode === 'new')
      call<{ documents: string }>('app:info')
        .then((i) => live && setLocation(`${i.documents}${sep}FreedomResearchNotes`))
        .catch(() => {})
    return () => {
      live = false
    }
  }, [mode])

  useEffect(() => {
    if (!dataDir) return
    let live = true
    setLoading(true)
    setListError(null)
    setListing(null)
    call<Listing>('zotero:list', dataDir)
      .then((l) => {
        if (!live) return
        setListing(l)
        setLibraryID(l.libraries.find((x) => x.type === 'user')?.id ?? l.libraries[0]?.id ?? null)
        setCollectionID(null)
      })
      .catch((err) => live && setListError(errorMessage(err)))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [dataDir])

  const rows = useMemo(() => (listing && libraryID !== null ? collectionRows(listing.collections, libraryID) : []), [listing, libraryID])
  const library = listing?.libraries.find((l) => l.id === libraryID)
  const collection = listing?.collections.find((c) => c.id === collectionID)
  const hasChildren = !!collection && rows.some((r) => r.c.parent === collection.id)

  // The project is named after what is imported, until the user names it.
  useEffect(() => {
    if (mode === 'new' && !nameTouched) setName(collection?.name ?? (library?.type === 'group' ? library.name : 'Zotero Library'))
  }, [mode, nameTouched, collection, library])

  const chooseFolder = async () => {
    const picked = await call<string | null>('dialog:pickFolder', {
      title: 'Choose the Zotero data folder (the folder with zotero.sqlite in it)',
      defaultPath: dataDir ?? undefined,
    }).catch(() => null)
    if (picked) setDataDir(picked)
  }

  const cleanName = name.replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim()
  const ready = !!dataDir && libraryID !== null && !loading && !listError && (mode === 'into' ? hasProject : !!cleanName && !!location)

  const run = async () => {
    if (!ready || running || !dataDir || libraryID === null) return
    setProgress({ text: mode === 'new' ? 'Creating the project…' : 'Starting…', fraction: 0 })
    useUi.setState({ busy: 'Importing from Zotero…' })
    try {
      if (mode === 'new' && !(await createProject(location, cleanName, true))) {
        setProgress(null)
        return
      }
      const result = await importFromZotero(
        {
          dataDir,
          libraryID,
          collectionID,
          subcollections: subcollections && hasChildren,
          notes,
          annotations,
          // Into a project, a collection arrives as a folder of its own; a new project is named after it instead.
          folder: mode === 'into' ? (collection?.name ?? library?.name) : undefined,
        },
        mode === 'new' ? null : parent,
        (text, fraction) => setProgress({ text, fraction }),
      )
      setSummary(result)
    } catch (err) {
      setProgress(null)
      toast(`The import from Zotero stopped: ${errorMessage(err)}`, { tone: 'error' })
    } finally {
      useUi.setState({ busy: null })
    }
  }

  const close = () => {
    if (!running) closeDialog()
  }

  if (summary) {
    const lines = [
      `${plural(summary.items, 'item')} imported, with ${plural(summary.files, 'document')}.`,
      summary.notes ? `${plural(summary.notes, 'Zotero note')} became notes.` : '',
      summary.highlights ? `${plural(summary.highlights, 'highlight')} and comments from Zotero’s PDF reader were placed on their pages.` : '',
      summary.duplicates ? `${plural(summary.duplicates, 'document')} already in the project ${summary.duplicates === 1 ? 'was' : 'were'} not copied again.` : '',
    ].filter(Boolean)
    return (
      <Modal
        title="Imported from Zotero"
        icon={<Library size={18} />}
        width={520}
        onClose={closeDialog}
        onSubmit={closeDialog}
        footer={
          <button type="button" className="btn btn-primary" data-autofocus onClick={closeDialog}>
            Done
          </button>
        }
      >
        <ul className="mb-2 list-disc pl-5 text-[13px] leading-relaxed">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        {summary.missing > 0 && (
          <p className="flex gap-2 rounded-md bg-panel2 px-3 py-2 text-[12.5px] text-fg2">
            <CircleAlert size={15} className="mt-0.5 flex-none text-danger" />
            <span>
              {plural(summary.missing, 'PDF')} could not be found on this computer. Zotero may keep {summary.missing === 1 ? 'it' : 'them'} online only: open the item in Zotero to
              download {summary.missing === 1 ? 'it' : 'them'}, then import again. Items already imported are skipped.
            </span>
          </p>
        )}
      </Modal>
    )
  }

  return (
    <Modal
      title={mode === 'new' ? 'New Project from Zotero' : 'Import from Zotero'}
      icon={<Library size={18} />}
      width={640}
      onClose={close}
      onSubmit={() => void run()}
      closeOnBackdrop={!running}
      footer={
        running ? (
          <div className="flex w-full items-center gap-3">
            <Loader2 size={16} className="flex-none animate-spin text-accent" />
            <div className="min-w-0 flex-1">
              <div className="mb-1 truncate text-[12.5px]">{progress?.text}</div>
              <div className="h-1.5 overflow-hidden rounded-full bg-panel2">
                <div className="h-full rounded-full bg-accent2 transition-[width]" style={{ width: `${Math.round((progress?.fraction ?? 0) * 100)}%` }} />
              </div>
            </div>
          </div>
        ) : (
          <>
            <button type="button" className="btn" onClick={closeDialog}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => void run()}>
              {mode === 'new' ? 'Create Project' : 'Import'}
            </button>
          </>
        )
      }
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-muted">
        Collections become folders. Each item keeps its details for citations, its PDF is copied into the project, and its notes and PDF highlights come too. Zotero’s library is only
        read, never changed, and Zotero can stay open.
      </p>

      <label className="mb-1 block text-[12.5px] font-medium text-fg2">Zotero data folder</label>
      <div className="mb-1 flex gap-2">
        <input
          className="field min-w-0 flex-1"
          value={detecting ? 'Looking for Zotero…' : dataDir ?? ''}
          placeholder="No Zotero library was found on this computer"
          readOnly
          title={dataDir ?? ''}
        />
        <button type="button" className="btn" disabled={running} onClick={() => void chooseFolder()}>
          <FolderOpen size={15} /> Choose Folder…
        </button>
      </div>
      <p className="mb-3 text-[11.5px] text-faint">
        The folder with <span className="font-medium">zotero.sqlite</span> in it. Zotero shows it under Settings, Advanced, Files and Folders.
      </p>

      {listError && (
        <p className="mb-3 flex gap-2 rounded-md bg-panel2 px-3 py-2 text-[12.5px] text-fg2">
          <CircleAlert size={15} className="mt-0.5 flex-none text-danger" />
          {listError}
        </p>
      )}

      {!detecting && !dataDir && !listError && (
        <p className="mb-3 rounded-md bg-panel2 px-3 py-2 text-[12.5px] text-fg2">
          Zotero’s library was not found in its usual place. If Zotero is installed, choose its data folder above. On another computer, copy the whole Zotero data folder (with its
          storage folder) and choose the copy.
        </p>
      )}

      {loading && (
        <p className="mb-3 flex items-center gap-2 text-[12.5px] text-muted">
          <Loader2 size={14} className="animate-spin" /> Reading the library…
        </p>
      )}

      {listing && (
        <>
          <div className="mb-1 flex items-center gap-2">
            <span className="text-[12.5px] font-medium text-fg2">What to import</span>
            <span className="flex-1" />
            {listing.libraries.length > 1 && (
              <select
                className="field h-7 w-auto text-[12.5px]"
                value={libraryID ?? ''}
                disabled={running}
                onChange={(e) => {
                  setLibraryID(Number(e.target.value))
                  setCollectionID(null)
                }}
              >
                {listing.libraries.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.count})
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="thin-scroll mb-3 max-h-[230px] overflow-auto rounded-lg border border-line p-1" role="listbox" aria-label="Zotero collections">
            <button
              type="button"
              role="option"
              aria-selected={collectionID === null}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] ${collectionID === null ? 'bg-sel font-semibold' : 'hover:bg-hover'}`}
              onClick={() => setCollectionID(null)}
              disabled={running}
            >
              <Library size={14} className="flex-none text-accent" />
              <span className="flex-1 truncate">The whole library{library ? ` (${library.name})` : ''}</span>
              <span className="text-[11.5px] text-muted tabular-nums">{library?.count ?? ''}</span>
            </button>
            {rows.map(({ c, depth }) => (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={collectionID === c.id}
                className={`flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-[12.5px] ${collectionID === c.id ? 'bg-sel font-semibold' : 'hover:bg-hover'}`}
                style={{ paddingLeft: 8 + (depth + 1) * 16 }}
                onClick={() => setCollectionID(c.id)}
                disabled={running}
              >
                <FolderOpen size={14} className="flex-none text-amber-500" />
                <span className="flex-1 truncate">{c.name}</span>
                <span className="text-[11.5px] text-muted tabular-nums">{c.count || ''}</span>
              </button>
            ))}
          </div>
          <div className="mb-3 grid gap-2.5">
            <Check
              checked={collectionID === null || (subcollections && hasChildren)}
              disabled={collectionID === null || !hasChildren}
              onChange={setSubcollections}
              title="Include subcollections, as folders"
              text={collectionID === null ? 'Every collection becomes a folder, and items in no collection go at the top.' : 'Collections inside this one become folders inside it.'}
            />
            <Check checked={notes} onChange={setNotes} title="Include Zotero notes" text="Each note on an item becomes a note on that source." />
            <Check
              checked={annotations}
              onChange={setAnnotations}
              title="Include highlights and comments from Zotero’s PDF reader"
              text="They are placed on the same words of the same pages, in the nearest colour."
            />
          </div>
        </>
      )}

      {mode === 'new' && (
        <div className="grid gap-2 border-t border-line pt-3">
          <div className="grid grid-cols-[110px_1fr] items-center gap-2">
            <label className="text-[12.5px] font-medium text-fg2">Project name</label>
            <input
              className="field"
              value={name}
              disabled={running}
              onChange={(e) => {
                setName(e.target.value)
                setNameTouched(true)
              }}
            />
            <label className="text-[12.5px] font-medium text-fg2">Location</label>
            <div className="flex gap-2">
              <input className="field min-w-0 flex-1" value={location} disabled={running} onChange={(e) => setLocation(e.target.value)} />
              <button
                type="button"
                className="btn"
                disabled={running}
                onClick={() =>
                  void call<string | null>('dialog:pickFolder', { title: 'Where should the project folder go?', defaultPath: location }).then((p) => {
                    if (p) setLocation(p)
                  })
                }
              >
                <FolderOpen size={15} /> Browse
              </button>
            </div>
          </div>
        </div>
      )}
      {mode === 'into' && !hasProject && <p className="text-[12.5px] text-danger">Open or create a project first.</p>}
    </Modal>
  )
}
