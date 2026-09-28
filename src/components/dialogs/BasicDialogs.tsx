import { useEffect, useState } from 'react'
import { FilePlus2, FolderOpen, Globe, Info, Save, TriangleAlert } from 'lucide-react'
import { call, platform } from '../../lib/api'
import { COLORS, COLOR_NAMES } from '../../lib/colors'
import { closeDialog, useUi } from '../../store/ui'
import { addWebsite, createProject, saveProjectAs } from '../../store/actions'
import { editManifest, saveTree, useProject } from '../../store/project'
import Modal from '../ui/Modal'

type Props = Record<string, unknown>

export function ConfirmDialog({ props }: { props: Props }) {
  const { title, message, detail, buttons, danger, cancel, resolve } = props as {
    title: string
    message: string
    detail?: string
    buttons: string[]
    danger?: number
    cancel?: number
    resolve: (i: number) => void
  }
  const answer = (i: number) => {
    closeDialog()
    resolve(i)
  }
  return (
    <Modal
      title={title}
      icon={danger !== undefined ? <TriangleAlert size={18} className="text-danger" /> : undefined}
      width={460}
      onClose={() => answer(cancel ?? -1)}
      footer={buttons.map((b, i) => (
        <button
          key={b}
          type="button"
          data-autofocus={i === 0 ? true : undefined}
          className={`btn ${i === danger ? 'btn-danger' : i === 0 ? 'btn-primary' : ''}`}
          onClick={() => answer(i)}
        >
          {b}
        </button>
      ))}
    >
      <p className="selectable text-[13.5px]">{message}</p>
      {detail && <p className="selectable mt-2 text-[12.5px] text-muted">{detail}</p>}
    </Modal>
  )
}

export function PromptDialog({ props }: { props: Props }) {
  const { title, label, value, ok, placeholder, resolve } = props as { title: string; label: string; value?: string; ok?: string; placeholder?: string; resolve: (v: string | null) => void }
  const [text, setText] = useState(value ?? '')
  const done = (v: string | null) => {
    closeDialog()
    resolve(v)
  }
  return (
    <Modal
      title={title}
      width={440}
      onClose={() => done(null)}
      onSubmit={() => done(text)}
      footer={
        <>
          <button type="button" className="btn" onClick={() => done(null)}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => done(text)}>
            {ok ?? 'OK'}
          </button>
        </>
      }
    >
      <label className="mb-1 block text-[12.5px] font-medium text-fg2">{label}</label>
      <input className="field" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} />
    </Modal>
  )
}

const sep = platform === 'win32' ? '\\' : '/'

/** New Project, and Save Project As: a name and a place for the project's folder. */
export function NewProjectDialog({ saveAs = false }: { saveAs?: boolean }) {
  const current = useProject((s) => s.manifest?.name)
  const root = useProject((s) => s.root)
  const [name, setName] = useState(saveAs && current ? `${current} copy` : '')
  const [parent, setParent] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (saveAs && root) {
      setParent(root.slice(0, Math.max(root.lastIndexOf('\\'), root.lastIndexOf('/'))))
      return
    }
    call<{ documents: string }>('app:info')
      .then((i) => setParent(`${i.documents}${sep}FreedomResearchNotes`))
      .catch(() => setParent(''))
  }, [saveAs, root])

  const clean = name.replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim()
  const submit = async () => {
    if (!clean || !parent || busy) return
    setBusy(true)
    const ok = saveAs ? await saveProjectAs(parent, clean) : await createProject(parent, clean)
    setBusy(false)
    if (ok) closeDialog()
  }

  return (
    <Modal
      title={saveAs ? 'Save Project As' : 'New Project'}
      icon={saveAs ? <Save size={18} /> : <FilePlus2 size={18} />}
      width={560}
      onClose={closeDialog}
      onSubmit={() => void submit()}
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!clean || !parent || busy} onClick={() => void submit()}>
            {saveAs ? 'Save a Copy' : 'Create Project'}
          </button>
        </>
      }
    >
      <p className="mb-4 text-[12.5px] leading-relaxed text-muted">
        {saveAs
          ? 'The whole project is copied to a new folder: papers, pictures, notes and their pictures. The copy is then opened, and the original is left as it is.'
          : 'A project is a folder that keeps everything together: the papers and pages you import, your notes, and the pictures of each passage. Folders inside the project keep it in order.'}
      </p>
      <label className="mb-1 block text-[12.5px] font-medium text-fg2">Project name</label>
      <input className="field mb-3" value={name} placeholder="Literature Review" onChange={(e) => setName(e.target.value)} autoFocus />
      <label className="mb-1 block text-[12.5px] font-medium text-fg2">Location</label>
      <div className="flex gap-2">
        <input className="field min-w-0 flex-1" value={parent} onChange={(e) => setParent(e.target.value)} />
        <button
          type="button"
          className="btn"
          onClick={() =>
            void call<string | null>('dialog:pickFolder', { title: 'Where should the project folder go?', defaultPath: parent }).then((p) => {
              if (p) setParent(p)
            })
          }
        >
          <FolderOpen size={15} /> Browse
        </button>
      </div>
      {clean && parent && (
        <p className="selectable mt-3 rounded-md bg-panel2 px-3 py-2 text-[12px] text-muted">
          The project folder will be <span className="font-medium text-fg2">{`${parent}${sep}${clean}`}</span>
        </p>
      )}
    </Modal>
  )
}

export function WebsiteDialog({ props }: { props: Props }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [capture, setCapture] = useState(true)
  const busy = useUi((s) => s.busy)
  const parent = (props.parent as string | null | undefined) ?? undefined
  const submit = async () => {
    if (!url.trim() || busy) return
    const ok = await addWebsite(url, title, capture, parent)
    if (ok) closeDialog()
  }
  return (
    <Modal
      title="Add a Website"
      icon={<Globe size={18} />}
      width={540}
      onClose={closeDialog}
      onSubmit={() => void submit()}
      closeOnBackdrop={!busy}
      footer={
        <>
          {busy && <span className="mr-auto text-[12px] text-muted">{busy}</span>}
          <button type="button" className="btn" onClick={closeDialog} disabled={!!busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!url.trim() || !!busy} onClick={() => void submit()}>
            {capture ? 'Capture and Add' : 'Add Link'}
          </button>
        </>
      }
    >
      <label className="mb-1 block text-[12.5px] font-medium text-fg2">Web address</label>
      <input className="field mb-3" value={url} placeholder="https://www.example.com/report" onChange={(e) => setUrl(e.target.value)} autoFocus />
      <label className="mb-1 block text-[12.5px] font-medium text-fg2">
        Title <span className="font-normal text-muted">(optional: the page's own title is used otherwise)</span>
      </label>
      <input className="field mb-4" value={title} onChange={(e) => setTitle(e.target.value)} />
      <label className="flex items-start gap-2.5 rounded-lg border border-line p-3">
        <input type="checkbox" className="mt-0.5 accent-teal-600" checked={capture} onChange={(e) => setCapture(e.target.checked)} />
        <span className="text-[12.5px] leading-relaxed">
          <span className="block font-semibold">Keep a PDF of the page as it is today (recommended)</span>
          <span className="text-muted">
            The page is saved with its address at the top and today's date and time at the bottom of every page, so it can be highlighted and quoted like a paper, and stays on record if the
            website changes. Untick to keep a link only.
          </span>
        </span>
      </label>
    </Modal>
  )
}

export function ProjectPropsDialog() {
  const manifest = useProject((s) => s.manifest)
  const root = useProject((s) => s.root)
  const [name, setName] = useState(manifest?.name ?? '')
  const [description, setDescription] = useState(manifest?.description ?? '')
  const [labels, setLabels] = useState<Record<string, string>>({ ...(manifest?.colorLabels ?? {}) })
  if (!manifest) return null
  const save = () => {
    editManifest((m) => ({
      ...m,
      name: name.trim() || m.name,
      description: description.trim(),
      colorLabels: Object.fromEntries(Object.entries(labels).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])),
    }))
    void saveTree()
    closeDialog()
  }
  return (
    <Modal
      title="Project Properties"
      icon={<Info size={18} />}
      width={560}
      onClose={closeDialog}
      onSubmit={save}
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={save}>
            Save
          </button>
        </>
      }
    >
      <label className="mb-1 block text-[12.5px] font-medium text-fg2">Name</label>
      <input className="field mb-3" value={name} onChange={(e) => setName(e.target.value)} />
      <label className="mb-1 block text-[12.5px] font-medium text-fg2">Description</label>
      <textarea className="field mb-4" rows={2} value={description} placeholder="What this project is for, such as the chapter or question it supports" onChange={(e) => setDescription(e.target.value)} />
      <div className="mb-1 text-[12.5px] font-medium text-fg2">What each highlight colour means</div>
      <p className="mb-2 text-[12px] text-muted">Optional. The meanings appear in menus, filters and exports, such as yellow for key findings and blue for definitions.</p>
      <div className="mb-4 grid grid-cols-2 gap-2">
        {COLOR_NAMES.map((c) => (
          <label key={c} className="flex items-center gap-2">
            <span className="h-4 w-4 flex-none rounded-full" style={{ background: COLORS[c].line }} />
            <input
              className="field h-7 text-[12.5px]"
              placeholder={COLORS[c].label}
              value={labels[c] ?? ''}
              onChange={(e) => setLabels((l) => ({ ...l, [c]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      <dl className="grid grid-cols-[90px_1fr] gap-y-1 rounded-md bg-panel2 p-3 text-[12px]">
        <dt className="text-muted">Folder</dt>
        <dd className="selectable break-all">{root}</dd>
        <dt className="text-muted">Created</dt>
        <dd>{new Date(manifest.created).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}</dd>
        <dt className="text-muted">Sources</dt>
        <dd>{manifest.items.filter((i) => i.type !== 'folder' && !i.trashed).length}</dd>
      </dl>
    </Modal>
  )
}
