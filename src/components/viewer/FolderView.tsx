import { useMemo } from 'react'
import { FileText, FolderOpen, Globe, Image as ImageIcon, Library, Link2, NotepadText } from 'lucide-react'
import type { Item } from '../../types'
import { citeAuthors, displayTitle } from '../../lib/citation'
import { formatDate, plural } from '../../lib/util'
import { useProject } from '../../store/project'
import { newNotePage, pickImport, selectItem } from '../../store/actions'
import { openDialog } from '../../store/ui'
import ItemIcon, { TYPE_LABELS } from '../ui/ItemIcon'

/**
 * A folder, or the whole project: a table of the sources in it, with their
 * authors, year and number of notes. Double-click a row to open it.
 */
export default function FolderView({ folder }: { folder: Item | null }) {
  const manifest = useProject((s) => s.manifest)
  const notes = useProject((s) => s.notes)
  const sources = useMemo(() => {
    const out: { item: Item; path: string }[] = []
    const items = manifest?.items ?? []
    const walk = (pid: string | null, path: string) => {
      for (const i of items) {
        if (i.parent !== pid || i.trashed) continue
        if (i.type === 'folder') walk(i.id, path ? `${path} › ${i.name}` : i.name)
        else out.push({ item: i, path })
      }
    }
    walk(folder?.id ?? null, '')
    return out
  }, [manifest, folder])
  const count = (i: Item) => notes[i.id]?.entries.filter((e) => e.listed).length ?? 0
  const total = sources.reduce((n, s) => n + count(s.item), 0)
  const parent = folder?.id ?? null

  return (
    <div className="thin-scroll min-h-0 flex-1 overflow-auto bg-panel">
      <div className="mx-auto max-w-5xl px-8 py-7">
        <div className="mb-1 flex items-center gap-2.5">
          <FolderOpen size={22} className="text-amber-500" />
          <h1 className="text-[20px] font-semibold tracking-tight">{folder ? folder.name : manifest?.name}</h1>
        </div>
        <p className="mb-5 text-[12.5px] text-muted">
          {plural(sources.length, 'source')} · {plural(total, 'note')}
          {!folder && manifest?.description ? ` · ${manifest.description}` : ''}
        </p>

        <div className="mb-6 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => void pickImport('pdf', parent)}>
            <FileText size={15} /> Import PDF
          </button>
          <button type="button" className="btn" onClick={() => void pickImport('html', parent)}>
            <Globe size={15} /> Web Page
          </button>
          <button type="button" className="btn" onClick={() => void pickImport('image', parent)}>
            <ImageIcon size={15} /> Picture
          </button>
          <button type="button" className="btn" onClick={() => openDialog('website', { parent })}>
            <Link2 size={15} /> Website
          </button>
          <button type="button" className="btn" onClick={() => void newNotePage(parent)}>
            <NotepadText size={15} /> Note Page
          </button>
          <button type="button" className="btn" onClick={() => openDialog('zotero', { mode: 'into', parent })}>
            <Library size={15} /> From Zotero
          </button>
        </div>

        {sources.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-line2 px-6 py-14 text-center">
            <FileText size={30} className="mx-auto mb-3 text-faint" />
            <p className="mb-1 text-[14px] font-semibold">Nothing here yet</p>
            <p className="mx-auto max-w-md text-[12.5px] leading-relaxed text-muted">
              Drag PDF papers, saved web pages or pictures from your computer onto the project panel, or use the buttons above. Everything you import is copied into the project folder, so the
              project keeps working wherever you move it.
            </p>
          </div>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] tracking-wide text-muted uppercase">
                <th className="border-b border-line py-2 pr-3 font-semibold">Title</th>
                <th className="w-44 border-b border-line py-2 pr-3 font-semibold">Authors</th>
                <th className="w-14 border-b border-line py-2 pr-3 font-semibold">Year</th>
                <th className="w-16 border-b border-line py-2 pr-3 text-right font-semibold">Notes</th>
                <th className="w-28 border-b border-line py-2 font-semibold">Added</th>
              </tr>
            </thead>
            <tbody>
              {sources.map(({ item, path }) => (
                <tr key={item.id} className="cursor-default hover:bg-hover" onClick={() => selectItem(item.id)} title={`Open “${item.name}”`}>
                  <td className="border-b border-line py-2 pr-3">
                    <div className="flex items-start gap-2">
                      <ItemIcon item={item} size={15} />
                      <div className="min-w-0">
                        <div className="line-clamp-2 font-medium">{displayTitle(item)}</div>
                        <div className="truncate text-[11.5px] text-faint">
                          {TYPE_LABELS[item.type]}
                          {path && ` · ${path}`}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="border-b border-line py-2 pr-3 text-fg2">{citeAuthors(item.meta?.authors)}</td>
                  <td className="border-b border-line py-2 pr-3 text-fg2 tabular-nums">{item.meta?.year}</td>
                  <td className="border-b border-line py-2 pr-3 text-right tabular-nums">{count(item) || ''}</td>
                  <td className="border-b border-line py-2 text-muted">{formatDate(item.added)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
