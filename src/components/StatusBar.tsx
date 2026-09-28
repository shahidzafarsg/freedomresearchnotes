import { CircleAlert, CircleCheck, FolderOpen, Loader2, Search } from 'lucide-react'
import { call } from '../lib/api'
import { plural } from '../lib/util'
import { saveProject } from '../store/actions'
import { useProject } from '../store/project'
import { useUi } from '../store/ui'

/** The bar along the bottom: where the project is, whether it is saved, and where you are in the document. */
export default function StatusBar() {
  const root = useProject((s) => s.root)
  const manifest = useProject((s) => s.manifest)
  const notes = useProject((s) => s.notes)
  const saveState = useProject((s) => s.saveState)
  const saveError = useProject((s) => s.saveError)
  const autoSave = useUi((s) => s.settings?.autoSave !== false)
  const viewer = useUi((s) => s.viewer)
  const indexing = useUi((s) => s.indexing)
  const busy = useUi((s) => s.busy)

  const sources = manifest?.items.filter((i) => i.type !== 'folder' && !i.trashed).length ?? 0
  const noteCount = Object.values(notes).reduce((n, d) => n + d.entries.filter((e) => e.listed).length, 0)

  return (
    <footer className="flex h-6 flex-none items-center gap-4 border-t border-line bg-panel2 px-3 text-[11.5px] text-muted">
      {root ? (
        <button type="button" className="flex min-w-0 items-center gap-1.5 hover:text-fg" title="Show the project folder" onClick={() => void call('project:reveal')}>
          <FolderOpen size={12} className="flex-none" />
          <span className="truncate">{root}</span>
        </button>
      ) : (
        <span>No project open</span>
      )}
      {manifest && (
        <button
          type="button"
          className="flex flex-none items-center gap-1.5 hover:text-fg"
          title={saveState === 'error' ? saveError ?? '' : autoSave ? 'Changes are saved automatically' : 'Save with Ctrl+S'}
          onClick={() => void saveProject()}
        >
          {saveState === 'saving' ? (
            <Loader2 size={12} className="animate-spin" />
          ) : saveState === 'error' ? (
            <CircleAlert size={12} className="text-danger" />
          ) : saveState === 'unsaved' ? (
            <span className="h-2 w-2 rounded-full bg-amber-500" />
          ) : (
            <CircleCheck size={12} className="text-accent" />
          )}
          {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Not saved' : saveState === 'unsaved' ? (autoSave ? 'Saving shortly' : 'Unsaved changes') : 'All changes saved'}
        </button>
      )}
      {busy && (
        <span className="flex min-w-0 items-center gap-1.5 text-fg2">
          <Loader2 size={12} className="flex-none animate-spin" />
          <span className="truncate">{busy}</span>
        </span>
      )}
      <span className="flex-1" />
      {indexing && (
        <span className="flex flex-none items-center gap-1.5" title="Documents are read once so the search can find words in them">
          <Search size={11} />
          Preparing search: {indexing.done} of {indexing.total}
        </span>
      )}
      {manifest && (
        <span className="flex-none">
          {plural(sources, 'source')} · {plural(noteCount, 'note')}
        </span>
      )}
      {viewer.pages > 0 && (
        <span className="flex-none tabular-nums">
          Page {viewer.page} of {viewer.pages}
        </span>
      )}
      {viewer.canZoom && <span className="w-10 flex-none text-right tabular-nums">{Math.round(viewer.zoom)}%</span>}
    </footer>
  )
}
