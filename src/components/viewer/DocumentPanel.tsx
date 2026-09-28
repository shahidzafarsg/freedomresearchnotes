import { ExternalLink, Info, Minimize2, MoreHorizontal, PanelLeftClose, Trash2 } from 'lucide-react'
import type { MouseEvent } from 'react'
import type { Item } from '../../types'
import { call, isMac } from '../../lib/api'
import { displayTitle } from '../../lib/citation'
import { useProject } from '../../store/project'
import { restoreItems, trashItems } from '../../store/actions'
import { openDialog, setLayout, showContextMenu, toast, useUi } from '../../store/ui'
import ItemIcon from '../ui/ItemIcon'
import PdfView from './PdfView'
import HtmlView from './HtmlView'
import ImageView from './ImageView'
import WebCard from './WebCard'
import NotePageView from './NotePageView'
import FolderView from './FolderView'

function Viewer({ item }: { item: Item }) {
  if (item.type === 'folder') return <FolderView folder={item} />
  if (item.type === 'note') return <NotePageView item={item} />
  if (!item.file) return item.type === 'web' ? <WebCard item={item} /> : <MissingFile item={item} />
  if (item.type === 'pdf' || (item.type === 'web' && item.file.toLowerCase().endsWith('.pdf'))) return <PdfView item={item} />
  if (item.type === 'html') return <HtmlView item={item} />
  if (item.type === 'image') return <ImageView item={item} />
  return <MissingFile item={item} />
}

function MissingFile({ item }: { item: Item }) {
  return <div className="grid flex-1 place-items-center p-8 text-muted">“{item.name}” has no file to show.</div>
}

/** The middle panel: the open document, note page or folder. */
export default function DocumentPanel() {
  const openItemId = useUi((s) => s.openItemId)
  const item = useProject((s) => s.manifest?.items.find((i) => i.id === openItemId))
  const treeOpen = useUi((s) => s.layout.treeOpen)

  const more = (e: MouseEvent<HTMLButtonElement>) => {
    if (!item) return
    const r = e.currentTarget.getBoundingClientRect()
    showContextMenu(r.right - 230, r.bottom + 4, [
      { label: 'Details…', icon: <Info size={14} />, onClick: () => openDialog('details', { id: item.id }) },
      ...(item.file
        ? [
            { label: 'Open in Another App', icon: <ExternalLink size={14} />, onClick: () => void call('project:openExternally', item.file).catch((err) => toast(String(err.message ?? err), { tone: 'error' })) },
            { label: isMac ? 'Show in Finder' : 'Show in Explorer', icon: <ExternalLink size={14} />, onClick: () => void call('project:reveal', item.file) },
          ]
        : []),
      { separator: true },
      item.trashed
        ? { label: 'Restore from the Trash', onClick: () => restoreItems([item.id]) }
        : { label: 'Move to the Trash', icon: <Trash2 size={14} />, danger: true, onClick: () => trashItems([item.id]) },
    ])
  }

  return (
    <>
      <div className="panel-head gap-2 bg-panel">
        {!treeOpen && (
          <button type="button" className="icon-btn -ml-1.5" title="Show the project panel" onClick={() => setLayout({ treeOpen: true })}>
            <PanelLeftClose size={16} className="rotate-180" />
          </button>
        )}
        {item ? (
          <>
            <ItemIcon item={item} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" title={item.file ?? item.name}>
              {item.type === 'folder' ? item.name : displayTitle(item)}
            </span>
            {item.type !== 'folder' && (
              <>
                <button type="button" className="icon-btn" title="Details of this source" onClick={() => openDialog('details', { id: item.id })}>
                  <Info size={16} />
                </button>
                <button type="button" className="icon-btn" title="More" onClick={more}>
                  <MoreHorizontal size={16} />
                </button>
              </>
            )}
          </>
        ) : (
          <span className="panel-title flex-1">Overview</span>
        )}
        <button type="button" className="icon-btn" title="Hide the document panel" onClick={() => setLayout({ viewerOpen: false })}>
          <Minimize2 size={15} />
        </button>
      </div>
      {item ? <Viewer key={item.id} item={item} /> : <FolderView folder={null} />}
    </>
  )
}
