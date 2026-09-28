import { FileText, Folder, FolderOpen, Globe, Image as ImageIcon, Link2, NotebookPen } from 'lucide-react'
import type { Item } from '../../types'

/** The icon for an item in the tree, the search and the folder view. */
export default function ItemIcon({ item, open = false, size = 16 }: { item: Pick<Item, 'type' | 'file'>; open?: boolean; size?: number }) {
  switch (item.type) {
    case 'folder':
      return open ? <FolderOpen size={size} className="flex-none text-amber-500" /> : <Folder size={size} className="flex-none text-amber-500" />
    case 'pdf':
      return <FileText size={size} className="flex-none text-rose-500" />
    case 'html':
      return <Globe size={size} className="flex-none text-sky-500" />
    case 'web':
      return item.file ? <Globe size={size} className="flex-none text-indigo-500" /> : <Link2 size={size} className="flex-none text-indigo-500" />
    case 'image':
      return <ImageIcon size={size} className="flex-none text-emerald-500" />
    case 'note':
      return <NotebookPen size={size} className="flex-none text-teal-600 dark:text-teal-400" />
  }
}

export const TYPE_LABELS: Record<Item['type'], string> = {
  folder: 'Folder',
  pdf: 'PDF document',
  html: 'Web page',
  web: 'Website',
  image: 'Picture',
  note: 'Note page',
}
