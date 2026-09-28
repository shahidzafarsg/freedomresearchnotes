import { useEffect, useMemo } from 'react'
import { BookOpen, Info } from 'lucide-react'
import type { Item } from '../../types'
import { apaReferenceText } from '../../lib/citation'
import { debounce } from '../../lib/util'
import { type ViewerApi, viewerBus } from '../../lib/viewerBus'
import { editNotes, useProject } from '../../store/project'
import { openDialog, useUi } from '../../store/ui'
import RichEditor from '../notes/RichEditor'

const IDLE_VIEWER = { kind: null, page: 0, pages: 0, zoom: 100, canZoom: false, canAnnotate: false, hasSelection: false }

/**
 * A note page: notes that are not taken from a file, such as your own ideas,
 * a lecture, or a printed book (give it its details, and cite it like any
 * other source). Notes dragged here from the Notes panel arrive as quotations
 * with their citations.
 */
export default function NotePageView({ item }: { item: Item }) {
  const page = useProject((s) => s.notes[item.id]?.page ?? '')
  const save = useMemo(() => debounce((html: string) => editNotes(item.id, (d) => ({ ...d, page: html })), 400), [item.id])
  const hasDetails = !!(item.meta?.title || item.meta?.authors?.length)

  useEffect(() => {
    const api: ViewerApi = {
      itemId: item.id,
      goToEntry: () => {},
      entryHere: () => null,
      applySelection: async () => false,
      hasSelection: () => false,
    }
    viewerBus.set(api)
    useUi.setState((s) => ({ viewer: { ...s.viewer, kind: 'note', canZoom: false, canAnnotate: false, page: 0, pages: 0 } }))
    return () => {
      save.flush?.()
      viewerBus.clear(api)
      useUi.setState({ viewer: IDLE_VIEWER })
    }
  }, [item.id, save])

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-panel">
      <div className="flex flex-none items-center gap-2 border-b border-line bg-panel2 px-4 py-1.5 text-[12px]">
        <BookOpen size={14} className="flex-none text-accent" />
        {hasDetails ? (
          <span className="min-w-0 flex-1 truncate text-fg2" title={apaReferenceText(item)}>
            {apaReferenceText(item)}
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-muted">Notes from a printed book, a lecture or your own thinking. Add its details to cite it like any other source.</span>
        )}
        <button type="button" className="btn btn-ghost btn-sm flex-none" onClick={() => openDialog('details', { id: item.id })}>
          <Info size={13} /> {hasDetails ? 'Details' : 'Add Details'}
        </button>
      </div>
      <RichEditor key={item.id} value={page} onChange={save} toolbar="full" placeholder="Write your notes here. Drag a note from the Notes panel to quote it with its citation." className="flex min-h-0 flex-1 flex-col" />
    </div>
  )
}
