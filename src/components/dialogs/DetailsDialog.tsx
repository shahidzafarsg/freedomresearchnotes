import { useState, type ReactNode } from 'react'
import { BookOpen, Loader2, Search, Sparkles } from 'lucide-react'
import type { Item, SourceKind, SourceMeta } from '../../types'
import { call } from '../../lib/api'
import { KIND_LABELS, apaReference, authorsToText, citeKey, inTextCitation, parseAuthors } from '../../lib/citation'
import { closePdf, detectDetails, openPdf } from '../../lib/pdf'
import { errorMessage, formatBytes, formatDate } from '../../lib/util'
import { nameFromDetails, renameItem, stripEmpty, updateMeta } from '../../store/actions'
import { useProject } from '../../store/project'
import { closeDialog, toast } from '../../store/ui'
import { TYPE_LABELS } from '../ui/ItemIcon'
import Modal from '../ui/Modal'

type Props = Record<string, unknown>

/** The form's fields: the details as text, authors one per line. */
interface Form {
  kind: SourceKind
  title: string
  authors: string
  year: string
  publication: string
  volume: string
  issue: string
  pages: string
  publisher: string
  doi: string
  url: string
  accessed: string
  abstract: string
  citeKey: string
}

function toForm(item: Item): Form {
  const m = item.meta ?? {}
  return {
    kind: m.kind ?? (item.type === 'web' ? 'webpage' : item.type === 'note' ? 'book' : 'article'),
    title: m.title ?? '',
    authors: authorsToText(m.authors),
    year: m.year ?? '',
    publication: m.publication ?? '',
    volume: m.volume ?? '',
    issue: m.issue ?? '',
    pages: m.pages ?? '',
    publisher: m.publisher ?? '',
    doi: m.doi ?? '',
    url: m.url ?? '',
    accessed: m.accessed ? m.accessed.slice(0, 10) : '',
    abstract: m.abstract ?? '',
    citeKey: m.citeKey ?? '',
  }
}

function toMeta(f: Form): SourceMeta {
  return stripEmpty<SourceMeta>({
    kind: f.kind,
    title: f.title.trim(),
    authors: parseAuthors(f.authors),
    year: f.year.trim(),
    publication: f.publication.trim(),
    volume: f.volume.trim(),
    issue: f.issue.trim(),
    pages: f.pages.trim(),
    publisher: f.publisher.trim(),
    doi: f.doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, ''),
    url: f.url.trim(),
    accessed: f.accessed ? new Date(`${f.accessed}T12:00:00`).toISOString() : '',
    abstract: f.abstract.trim(),
    citeKey: f.citeKey.trim(),
  }) as SourceMeta
}

/** What the "published in" field is called for each kind of source. */
const PUBLICATION_LABEL: Record<SourceKind, string> = {
  article: 'Journal',
  preprint: 'Repository',
  book: 'Series',
  chapter: 'Book title',
  conference: 'Proceedings',
  report: 'Series',
  thesis: 'Degree',
  webpage: 'Website',
  dataset: 'Repository',
  other: 'Published in',
}

const PUBLISHER_LABEL: Partial<Record<SourceKind, string>> = { thesis: 'University', report: 'Institution', webpage: 'Organisation' }

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={wide ? 'col-span-2 block' : 'block'}>
      <span className="mb-1 block text-[12px] font-medium text-fg2">{label}</span>
      {children}
    </label>
  )
}

/**
 * The details of a source: what it is, who wrote it, when and where it was
 * published. Citations, the reference list and BibTeX are made from them.
 */
export function DetailsDialog({ props }: { props: Props }) {
  const id = String(props.id ?? '')
  const item = useProject((s) => s.manifest?.items.find((i) => i.id === id))
  const [form, setForm] = useState<Form | null>(() => (item ? toForm(item) : null))
  const [busy, setBusy] = useState<string | null>(null)
  const [rename, setRename] = useState(false)

  if (!item || !form) return null
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f))
  const meta = toMeta(form)
  const preview: Item = { ...item, meta }
  const newName = nameFromDetails(meta)
  const canRename = !!newName && newName !== item.name && item.type !== 'folder'
  const isPdf = !!item.file?.toLowerCase().endsWith('.pdf')

  /** Fills the empty fields from what was found, keeping what is already there. */
  const merge = (found: SourceMeta, replace = false) => {
    const current = toMeta(form)
    const next: SourceMeta = replace ? { ...current, ...stripEmpty(found) } : { ...stripEmpty(found), ...current }
    if (replace && found.kind) next.kind = found.kind
    setForm(toForm({ ...item, meta: next }))
  }

  const lookUp = async () => {
    if (!form.doi.trim()) return
    setBusy('Looking up the DOI at Crossref…')
    try {
      merge(await call<SourceMeta>('meta:lookupDoi', form.doi.trim()), true)
      toast('Details filled in from Crossref', { tone: 'success' })
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const readPdf = async () => {
    if (!item.file) return
    setBusy('Reading the PDF…')
    try {
      const doc = await openPdf(await call<Uint8Array>('project:readFile', item.file))
      let found: SourceMeta
      try {
        found = await detectDetails(doc)
      } finally {
        closePdf(doc)
      }
      if (found.doi && !form.doi.trim()) {
        try {
          found = { ...found, ...stripEmpty(await call<SourceMeta>('meta:lookupDoi', found.doi)) }
        } catch {
          /* offline: what the PDF says */
        }
      }
      if (!Object.keys(stripEmpty(found)).length) toast('No details were found in this PDF. Fill them in by hand, or paste its DOI and press Look Up.')
      else merge(found)
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    updateMeta(item.id, meta)
    if (rename && canRename) await renameItem(item.id, newName)
    closeDialog()
  }

  const k = form.kind
  const showVolume = k === 'article' || k === 'preprint'
  const showPages = k === 'article' || k === 'chapter' || k === 'conference' || k === 'preprint'
  const showAccessed = k === 'webpage' || item.type === 'web' || k === 'other'

  return (
    <Modal
      title="Details"
      icon={<BookOpen size={18} />}
      width={760}
      onClose={closeDialog}
      onSubmit={() => void save()}
      footer={
        <>
          {busy ? (
            <span className="mr-auto flex items-center gap-2 text-[12px] text-muted">
              <Loader2 size={14} className="animate-spin" /> {busy}
            </span>
          ) : (
            canRename && (
              <label className="mr-auto flex min-w-0 items-center gap-2 text-[12px] text-fg2" title={newName}>
                <input type="checkbox" className="accent-teal-600" checked={rename} onChange={(e) => setRename(e.target.checked)} />
                <span className="truncate">
                  Also rename it “{newName}”
                </span>
              </label>
            )
          )}
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void save()}>
            Save
          </button>
        </>
      }
    >
      <div className="mb-3 flex items-center gap-2 text-[12px] text-muted">
        <span className="min-w-0 flex-1 truncate">
          {TYPE_LABELS[item.type]} · <span className="text-fg2">{item.name}</span>
          {item.size ? ` · ${formatBytes(item.size)}` : ''} · added {formatDate(item.added)}
        </span>
        {isPdf && (
          <button type="button" className="btn btn-sm" disabled={!!busy} onClick={() => void readPdf()} title="Find the title, authors and DOI printed in the PDF, and fill in the empty fields">
            <Sparkles size={13} /> Find Details in the PDF
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label="Kind of source">
          <select className="field" value={form.kind} onChange={(e) => set({ kind: e.target.value as SourceKind })}>
            {Object.entries(KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="DOI">
          <div className="flex gap-2">
            <input className="field min-w-0 flex-1" value={form.doi} placeholder="10.1000/xyz123" onChange={(e) => set({ doi: e.target.value })} />
            <button type="button" className="btn" disabled={!form.doi.trim() || !!busy} onClick={() => void lookUp()} title="Fill in the details from Crossref">
              <Search size={14} /> Look Up
            </button>
          </div>
        </Field>
        <Field label="Title" wide>
          <input className="field" value={form.title} placeholder={item.name} onChange={(e) => set({ title: e.target.value })} data-autofocus />
        </Field>
        <Field label="Authors (one per line: Family, Given)">
          <textarea className="field" rows={4} value={form.authors} placeholder={'Smith, Jane\nJones, K. L.'} onChange={(e) => set({ authors: e.target.value })} />
        </Field>
        <div className="grid content-start gap-3">
          <div className="grid grid-cols-[90px_1fr] gap-3">
            <Field label="Year">
              <input className="field" value={form.year} placeholder="2024" onChange={(e) => set({ year: e.target.value })} />
            </Field>
            <Field label={PUBLICATION_LABEL[k]}>
              <input className="field" value={form.publication} onChange={(e) => set({ publication: e.target.value })} />
            </Field>
          </div>
          {(showVolume || showPages) && (
            <div className="grid grid-cols-3 gap-3">
              {showVolume && (
                <Field label="Volume">
                  <input className="field" value={form.volume} onChange={(e) => set({ volume: e.target.value })} />
                </Field>
              )}
              {showVolume && (
                <Field label="Issue">
                  <input className="field" value={form.issue} onChange={(e) => set({ issue: e.target.value })} />
                </Field>
              )}
              {showPages && (
                <Field label="Pages">
                  <input className="field" value={form.pages} placeholder="211–229" onChange={(e) => set({ pages: e.target.value })} />
                </Field>
              )}
            </div>
          )}
        </div>
        <Field label={PUBLISHER_LABEL[k] ?? 'Publisher'}>
          <input className="field" value={form.publisher} onChange={(e) => set({ publisher: e.target.value })} />
        </Field>
        <Field label="Web address">
          <input className="field" value={form.url} placeholder="https://" onChange={(e) => set({ url: e.target.value })} />
        </Field>
        {showAccessed && (
          <Field label="Read or captured on">
            <input type="date" className="field" value={form.accessed} onChange={(e) => set({ accessed: e.target.value })} />
          </Field>
        )}
        <Field label="BibTeX key">
          <input className="field" value={form.citeKey} placeholder={citeKey({ ...preview, meta: { ...meta, citeKey: undefined } }, new Set())} onChange={(e) => set({ citeKey: e.target.value })} />
        </Field>
        <Field label="Abstract" wide>
          <textarea className="field" rows={3} value={form.abstract} onChange={(e) => set({ abstract: e.target.value })} />
        </Field>
      </div>

      <div className="mt-4 rounded-lg border border-line bg-panel2 px-3.5 py-2.5">
        <div className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Reference (APA 7th edition)</div>
        <p className="selectable pl-6 -indent-6 font-serif text-[13px] leading-relaxed">
          {apaReference(preview).map((r, i) => (r.italic ? <i key={i}>{r.text}</i> : <span key={i}>{r.text}</span>))}
        </p>
        <p className="selectable mt-1 text-[12px] text-muted">
          In the text: <span className="text-fg2">{inTextCitation(preview)}</span>
        </p>
      </div>
    </Modal>
  )
}
