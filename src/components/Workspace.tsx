import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ArrowLeftToLine, ArrowRightToLine, BookOpen, FolderTree, NotebookText, PanelLeftOpen, PanelRightOpen } from 'lucide-react'
import { setLayout, useUi } from '../store/ui'
import { shortcutLabel } from '../lib/api'
import { goToNotesHere, goToPlaceOfActive } from '../lib/sync'
import { clamp } from '../lib/util'
import ProjectTree from './tree/ProjectTree'
import DocumentPanel from './viewer/DocumentPanel'
import NotesPanel from './notes/NotesPanel'

function Collapsed({ label, icon, onOpen, side }: { label: string; icon: ReactNode; onOpen: () => void; side: 'left' | 'right' | 'middle' }) {
  return (
    <div
      className={`collapsed-strip ${side === 'left' ? 'border-r' : side === 'right' ? 'border-l' : 'border-x'} border-line`}
      onDoubleClick={onOpen}
      title={`Show the ${label.toLowerCase()} panel`}
    >
      <button type="button" className="icon-btn" aria-label={`Show the ${label} panel`} onClick={onOpen}>
        {side === 'right' ? <PanelRightOpen size={16} /> : <PanelLeftOpen size={16} />}
      </button>
      <span className="text-muted">{icon}</span>
      <span className="vlabel" onClick={onOpen}>
        {label}
      </span>
    </div>
  )
}

/**
 * The three panels: the project on the left, the document in the middle and
 * the notes on the right. Each can be collapsed to a strip and widened by
 * dragging its edge; the arrows between document and notes move between a
 * place and its notes.
 */
export default function Workspace() {
  const layout = useUi((s) => s.layout)
  const hasEntry = useUi((s) => !!s.activeEntryId)
  const box = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<'tree' | 'notes' | null>(null)

  const startDrag = (which: 'tree' | 'notes', e: ReactPointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const start = which === 'tree' ? layout.treeWidth : layout.notesWidth
    const total = box.current?.clientWidth ?? window.innerWidth
    setDragging(which)
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      if (which === 'tree') {
        const max = Math.max(200, total - (layout.notesOpen ? layout.notesWidth : 0) - 340)
        useUi.setState((s) => ({ layout: { ...s.layout, treeWidth: clamp(start + dx, 180, Math.min(560, max)) } }))
      } else {
        const max = Math.max(300, total - (layout.treeOpen ? layout.treeWidth : 34) - 340)
        useUi.setState((s) => ({ layout: { ...s.layout, notesWidth: clamp(start - dx, 280, Math.min(900, max)) } }))
      }
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      setDragging(null)
      setLayout({})
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  return (
    <div ref={box} className={`flex min-h-0 flex-1 ${dragging ? 'cursor-col-resize select-none' : ''}`}>
      {layout.treeOpen ? (
        <>
          <section className="flex flex-none flex-col border-r border-line bg-panel" style={{ width: layout.treeWidth }} aria-label="Project">
            <ProjectTree />
          </section>
          <div
            className={`resizer ${dragging === 'tree' ? 'dragging' : ''}`}
            onPointerDown={(e) => startDrag('tree', e)}
            onDoubleClick={() => setLayout({ treeWidth: 270 })}
            title="Drag to resize"
          />
        </>
      ) : (
        <Collapsed label="Project" icon={<FolderTree size={15} />} side="left" onOpen={() => setLayout({ treeOpen: true })} />
      )}

      {layout.viewerOpen ? (
        <section className="flex min-w-0 flex-1 flex-col bg-canvas" aria-label="Document">
          <DocumentPanel />
        </section>
      ) : (
        <Collapsed label="Document" icon={<BookOpen size={15} />} side="middle" onOpen={() => setLayout({ viewerOpen: true })} />
      )}

      {layout.viewerOpen && layout.notesOpen && (
        <div className="sync-rail" onPointerDown={(e) => startDrag('notes', e)} onDoubleClick={() => setLayout({ notesWidth: 400 })}>
          <button type="button" title={`Show the notes for this place in the document (${shortcutLabel('Alt+Right')})`} aria-label="Show notes for this place" onClick={goToNotesHere}>
            <ArrowRightToLine size={14} />
          </button>
          <button
            type="button"
            title={`Show the place of the selected note in the document (${shortcutLabel('Alt+Left')})`}
            aria-label="Show the place of the selected note"
            onClick={goToPlaceOfActive}
            style={{ opacity: hasEntry ? 1 : 0.5 }}
          >
            <ArrowLeftToLine size={14} />
          </button>
        </div>
      )}

      {layout.notesOpen ? (
        <section
          className={`flex min-w-0 flex-col bg-panel ${layout.viewerOpen ? 'flex-none' : 'flex-1 border-l border-line'}`}
          style={layout.viewerOpen ? { width: layout.notesWidth } : undefined}
          aria-label="Notes"
        >
          <NotesPanel />
        </section>
      ) : (
        <Collapsed label="Notes" icon={<NotebookText size={15} />} side="right" onOpen={() => setLayout({ notesOpen: true })} />
      )}
    </div>
  )
}
