import { useMemo, useState, type ReactNode } from 'react'
import { BookMarked, CheckCircle2, ExternalLink, FileCode2, FileDown, FileText, FileType2, FolderOpen, Hash, Loader2 } from 'lucide-react'
import type { Item } from '../../types'
import { call, isMac } from '../../lib/api'
import { errorMessage, plural } from '../../lib/util'
import { DEFAULT_OPTIONS, type ExportFormat, type ExportOptions, type ExportScope, FORMATS, countNotes, gather, runExport } from '../../lib/export'
import { displayTitle } from '../../lib/citation'
import { itemById, useProject } from '../../store/project'
import { closeDialog, toast, ui, useUi } from '../../store/ui'
import Modal from '../ui/Modal'

type Props = Record<string, unknown>

const ICONS: Record<ExportFormat, ReactNode> = {
  docx: <FileText size={18} />,
  html: <FileCode2 size={18} />,
  markdown: <Hash size={18} />,
  bibtex: <BookMarked size={18} />,
  pdf: <FileType2 size={18} />,
}

const ORDER: ExportFormat[] = ['docx', 'html', 'markdown', 'bibtex', 'pdf']

const OPTIONS_KEY = 'frn.export.options'

function loadOptions(): ExportOptions {
  try {
    return { ...DEFAULT_OPTIONS, ...JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') }
  } catch {
    return DEFAULT_OPTIONS
  }
}

function storeOptions(options: ExportOptions) {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options))
  } catch {
    /* no storage: the defaults next time */
  }
}

const isPdf = (item: Item | undefined) => !!item?.file?.toLowerCase().endsWith('.pdf')

/** Which options mean something for a format. */
const USES: Record<ExportFormat, (keyof ExportOptions)[]> = {
  docx: ['screenshots', 'comments', 'highlights', 'tags', 'notePages', 'references'],
  html: ['screenshots', 'comments', 'highlights', 'tags', 'notePages', 'references', 'documents'],
  markdown: ['screenshots', 'comments', 'highlights', 'tags', 'notePages', 'references', 'documents'],
  bibtex: ['bibNotes', 'comments', 'highlights', 'tags'],
  pdf: [],
}

const OPTION_TEXT: Record<keyof ExportOptions, { title: string; text: string }> = {
  screenshots: { title: 'A picture of each passage in its place', text: 'Shows the passage highlighted on its page, as it looks in the source.' },
  comments: { title: 'Your comments', text: 'What you wrote about each passage, and your own notes.' },
  highlights: { title: 'Highlights not added to the notes', text: 'Plain highlights too, not only the notes in the Notes panel.' },
  tags: { title: 'Tags', text: 'The tags given to each note.' },
  notePages: { title: 'The text of note pages', text: 'What is written on each note page, before its notes.' },
  references: { title: 'A reference list at the end', text: 'Every source in APA 7th edition style.' },
  documents: { title: 'Copies of the documents', text: 'The PDFs and pages go in the folder beside the export, and each source links to its copy.' },
  bibNotes: { title: 'Notes in each entry’s annote field', text: 'The passages, with their pages, and your comments. Zotero and JabRef show them.' },
}

/**
 * Export: what to export (the project, a folder or one source), in which
 * format, with which parts; then where to save it.
 */
export function ExportDialog({ props }: { props: Props }) {
  const manifest = useProject((s) => s.manifest)
  const notes = useProject((s) => s.notes)
  const openItem = useUi((s) => itemById(s.openItemId))
  const given = props.scope as ExportScope | undefined
  const [format, setFormat] = useState<ExportFormat>((props.format as ExportFormat) ?? 'docx')
  const [options, setOptions] = useState<ExportOptions>(loadOptions)
  const [progress, setProgress] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  // The folder and source the export can be narrowed to: those given, or those open.
  const scopeItem = given?.kind === 'item' ? itemById(given.id) : openItem && openItem.type !== 'folder' ? openItem : undefined
  const scopeFolder = given?.kind === 'folder' ? itemById(given.id) : openItem?.type === 'folder' ? openItem : scopeItem?.parent ? itemById(scopeItem.parent) : undefined
  const initialScope: ExportScope['kind'] = given?.kind ?? (props.format === 'pdf' ? 'item' : 'project')
  const [scopeKind, setScopeKind] = useState<ExportScope['kind']>(initialScope)

  const scope: ExportScope =
    scopeKind === 'item' && scopeItem ? { kind: 'item', id: scopeItem.id } : scopeKind === 'folder' && scopeFolder ? { kind: 'folder', id: scopeFolder.id } : { kind: 'project' }

  const pdfReady = scope.kind === 'item' && isPdf(scopeItem)
  const summary = useMemo(() => {
    if (!manifest) return null
    const data = gather(scope, options)
    return { sources: data.sources.length, notes: countNotes(data) }
  }, [manifest, notes, scope.kind, scopeItem?.id, scopeFolder?.id, options])

  const setOption = (key: keyof ExportOptions, value: boolean) =>
    setOptions((o) => {
      const next = { ...o, [key]: value }
      storeOptions(next)
      return next
    })

  const chooseFormat = (f: ExportFormat) => {
    setFormat(f)
    if (f === 'pdf' && scopeItem && isPdf(scopeItem)) setScopeKind('item')
  }

  const run = async () => {
    if (progress) return
    if (format === 'pdf' && !pdfReady) return
    setProgress('Getting ready…')
    useUi.setState({ busy: 'Exporting…' })
    try {
      const file = await runExport(scope, format, options, (text) => setProgress(text))
      if (file) setDone(file)
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' })
    } finally {
      setProgress(null)
      useUi.setState({ busy: null })
    }
  }

  if (done) {
    const name = done.slice(Math.max(done.lastIndexOf('/'), done.lastIndexOf('\\')) + 1)
    const openFile = () =>
      void call('export:open', done)
        .then(closeDialog)
        .catch((err) => toast(errorMessage(err), { tone: 'error' }))
    return (
      <Modal
        title="Exported"
        icon={<CheckCircle2 size={18} />}
        width={500}
        onClose={closeDialog}
        onSubmit={openFile}
        footer={
          <>
            <button type="button" className="btn mr-auto" onClick={closeDialog}>
              Close
            </button>
            <button type="button" className="btn" onClick={() => void call('export:reveal', done).then(closeDialog)}>
              <FolderOpen size={15} /> {isMac ? 'Show in Finder' : 'Show in Folder'}
            </button>
            <button type="button" className="btn btn-primary" data-autofocus onClick={openFile}>
              <ExternalLink size={15} /> Open
            </button>
          </>
        }
      >
        <p className="mb-1 text-[13px]">
          <span className="font-semibold">{name}</span> is ready.
        </p>
        <p className="selectable text-[12px] break-all text-muted">{done}</p>
        {(format === 'html' || format === 'markdown') && (
          <p className="mt-3 text-[12px] text-muted">Its pictures{options.documents ? ' and documents' : ''} are in the folder beside it. Keep the two together when you move or share it.</p>
        )}
      </Modal>
    )
  }

  const scopeButton = (kind: ExportScope['kind'], label: string, detail: string, disabled = false) => (
    <button
      type="button"
      aria-pressed={scopeKind === kind}
      disabled={disabled || !!progress}
      onClick={() => setScopeKind(kind)}
      className={`flex min-w-0 flex-1 flex-col items-start rounded-lg border px-3 py-2 text-left ${
        scopeKind === kind ? 'border-accent2 bg-sel' : 'border-line hover:bg-hover'
      } ${disabled ? 'opacity-45' : ''}`}
    >
      <span className="text-[12.5px] font-semibold">{label}</span>
      <span className="w-full truncate text-[11.5px] text-muted">{detail}</span>
    </button>
  )

  const uses = USES[format]
  const nothing = format !== 'pdf' && summary && summary.sources === 0

  return (
    <Modal
      title="Export"
      icon={<FileDown size={18} />}
      width={720}
      onClose={() => !progress && closeDialog()}
      onSubmit={() => void run()}
      closeOnBackdrop={!progress}
      footer={
        progress ? (
          <span className="mr-auto flex min-w-0 items-center gap-2 text-[12.5px] text-fg2">
            <Loader2 size={15} className="flex-none animate-spin text-accent" />
            <span className="truncate">{progress}</span>
          </span>
        ) : (
          <>
            <span className="mr-auto text-[12px] text-muted">
              {format === 'pdf'
                ? pdfReady
                  ? `${plural(summary?.notes ?? 0, 'note')} and highlights will be written into the copy.`
                  : 'Choose one PDF source.'
                : summary
                  ? `${plural(summary.sources, 'source')}, ${plural(summary.notes, 'note')}`
                  : ''}
            </span>
            <button type="button" className="btn" onClick={closeDialog}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={(format === 'pdf' && !pdfReady) || !!nothing} onClick={() => void run()}>
              Export…
            </button>
          </>
        )
      }
    >
      <div className="mb-1.5 text-[12.5px] font-medium text-fg2">What to export</div>
      <div className="mb-4 flex gap-2">
        {scopeButton('project', 'The whole project', manifest?.name ?? '')}
        {scopeButton('folder', 'A folder', scopeFolder?.name ?? 'Open or select a folder first', !scopeFolder)}
        {scopeButton('item', 'One source', scopeItem ? displayTitle(scopeItem) : 'Open a source first', !scopeItem)}
      </div>

      <div className="mb-1.5 text-[12.5px] font-medium text-fg2">Format</div>
      <div className="mb-4 grid grid-cols-5 gap-2">
        {ORDER.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={format === f}
            disabled={!!progress}
            onClick={() => chooseFormat(f)}
            className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-center ${format === f ? 'border-accent2 bg-sel text-fg' : 'border-line text-fg2 hover:bg-hover'}`}
          >
            <span className={format === f ? 'text-accent' : 'text-muted'}>{ICONS[f]}</span>
            <span className="text-[12px] leading-tight font-semibold">{FORMATS[f].label}</span>
            <span className="text-[11px] text-faint">.{FORMATS[f].ext}</span>
          </button>
        ))}
      </div>
      <p className="mb-4 rounded-md bg-panel2 px-3 py-2 text-[12px] leading-relaxed text-fg2">{FORMATS[format].hint}</p>

      {uses.length > 0 && (
        <>
          <div className="mb-1.5 text-[12.5px] font-medium text-fg2">Include</div>
          <div className="grid grid-cols-2 gap-x-5 gap-y-2.5">
            {uses.map((key) => (
              <label key={key} className="flex items-start gap-2.5">
                <input type="checkbox" className="mt-0.5 accent-teal-600" checked={options[key]} disabled={!!progress} onChange={(e) => setOption(key, e.target.checked)} />
                <span className="text-[12.5px] leading-snug">
                  <span className="block font-medium">{OPTION_TEXT[key].title}</span>
                  <span className="text-muted">{OPTION_TEXT[key].text}</span>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      {format === 'pdf' && (
        <p className="text-[12px] leading-relaxed text-muted">
          The original stays as it is. The copy has your highlights as PDF highlights and your comments as notes on them, signed with the name set in{' '}
          {isMac ? 'Settings' : 'Preferences'}
          {ui().settings?.authorName ? ` (${ui().settings?.authorName})` : ''}.
        </p>
      )}
      {nothing && <p className="mt-3 text-[12.5px] text-danger">There are no sources here to export yet.</p>}
    </Modal>
  )
}
