import type { ReactNode } from 'react'
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  BookMarked,
  BookOpen,
  Camera,
  ChevronUp,
  Download,
  FilePlus2,
  FileText,
  FileType2,
  FolderOpen,
  FolderPlus,
  Globe,
  Highlighter,
  Image as ImageIcon,
  Library,
  Link2,
  MessageSquarePlus,
  MousePointer2,
  NotebookPen,
  NotepadText,
  PanelLeft,
  PanelRight,
  Save,
  SquarePen,
  StickyNote,
  Trash2,
  CircleHelp,
} from 'lucide-react'
import { commands, runCommand } from '../commands'
import { COLORS, COLOR_NAMES } from '../lib/colors'
import { shortcutLabel } from '../lib/api'
import { setLayout, updateSettings, useUi } from '../store/ui'
import { useProject } from '../store/project'
import type { ColorName } from '../types'

function tip(id: string, extra?: string) {
  const c = commands[id]
  const key = c?.shortcut ? ` (${shortcutLabel(c.shortcut)})` : ''
  return `${c?.label.replace(/…$/, '') ?? ''}${key}${extra ? `\n${extra}` : ''}`
}

function Large({ id, icon, label, hint }: { id: string; icon: ReactNode; label: string; hint?: string }) {
  const c = commands[id]
  const enabled = c.enabled ? c.enabled() : true
  const pressed = c.checked?.()
  return (
    <button type="button" className="rb-large" title={tip(id, hint)} disabled={!enabled} aria-pressed={pressed} onClick={() => runCommand(id)}>
      {icon}
      <span>{label}</span>
    </button>
  )
}

function Small({ id, icon, label }: { id: string; icon: ReactNode; label: string }) {
  const c = commands[id]
  const enabled = c.enabled ? c.enabled() : true
  return (
    <button type="button" className="rb-small" title={tip(id)} disabled={!enabled} aria-pressed={c.checked?.()} onClick={() => runCommand(id)}>
      {icon}
      <span className="rb-text">{label}</span>
    </button>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rb-group" role="group" aria-label={label}>
      <div className="rb-group-body">{children}</div>
      <div className="rb-label">{label}</div>
    </div>
  )
}

function Stack({ children }: { children: ReactNode }) {
  return <div className="rb-stack">{children}</div>
}

/** The highlight colours, as a small palette. */
function Colours() {
  const color = useUi((s) => s.color)
  const labels = useProject((s) => s.manifest?.colorLabels)
  const choose = (c: ColorName) => {
    useUi.setState({ color: c })
    void updateSettings({ highlightColor: c })
  }
  return (
    <div className="grid grid-cols-3 content-center gap-1.5 px-1.5">
      {COLOR_NAMES.map((c) => (
        <button
          key={c}
          type="button"
          title={`Highlight colour: ${COLORS[c].label}${labels?.[c] ? ` (${labels[c]})` : ''}`}
          aria-pressed={color === c}
          onClick={() => choose(c)}
          className="grid h-[22px] w-[22px] place-items-center rounded-full transition-transform hover:scale-110"
          style={{ background: COLORS[c].line, boxShadow: color === c ? `0 0 0 2px var(--ribbon), 0 0 0 4px ${COLORS[c].line}` : undefined }}
        />
      ))}
    </div>
  )
}

const I = 22
const S = 15

/**
 * The ribbon: the commands used most, grouped as they are used, from opening
 * a project and importing papers to highlighting, taking notes and exporting.
 * Everything here is also in the menus; Ctrl+F1 hides the ribbon.
 */
export default function Ribbon() {
  // Buttons show what is possible and chosen right now.
  useUi((s) => s.viewer)
  useUi((s) => s.tool)
  useUi((s) => s.selection)
  useUi((s) => s.openItemId)
  useUi((s) => s.activeEntryId)
  useUi((s) => s.settings)
  useUi((s) => s.layout)
  useProject((s) => !!s.manifest)

  return (
    <div className="ribbon relative flex flex-none items-stretch overflow-hidden pr-8" role="toolbar" aria-label="Ribbon">
      <Group label="Project">
        <Large id="openProject" icon={<FolderOpen size={I} />} label="Open" />
        <Large id="save" icon={<Save size={I} />} label="Save" />
        <Stack>
          <Small id="newProject" icon={<FilePlus2 size={S} />} label="New Project" />
          <Small id="newFromZotero" icon={<Library size={S} />} label="From Zotero" />
          <Small id="saveAs" icon={<Download size={S} />} label="Save As" />
        </Stack>
      </Group>

      <Group label="Import">
        <Large id="importPdf" icon={<FileText size={I} />} label="PDF" hint="Import PDF papers into the selected folder. You can also drag them onto the window." />
        <Stack>
          <Small id="importHtml" icon={<Globe size={S} />} label="Web Page" />
          <Small id="importImage" icon={<ImageIcon size={S} />} label="Picture" />
          <Small id="addWebsite" icon={<Link2 size={S} />} label="Website" />
        </Stack>
      </Group>

      <Group label="Organise">
        <Stack>
          <Small id="newFolder" icon={<FolderPlus size={S} />} label="New Folder" />
          <Small id="newNotePage" icon={<NotepadText size={S} />} label="Note Page" />
          <Small id="delete" icon={<Trash2 size={S} />} label="Delete" />
        </Stack>
      </Group>

      <Group label="Annotate">
        <Large id="toolHighlight" icon={<Highlighter size={I} />} label="Highlight" hint="Text you select is highlighted." />
        <Large id="toolHighlightNote" icon={<SquarePen size={I} />} label="Highlight + Note" hint="Text you select is highlighted and added to your notes." />
        <Large id="toolNote" icon={<MessageSquarePlus size={I} />} label="Add to Notes" hint="Text you select is added to your notes without a highlight." />
        <Stack>
          <Small id="toolSelect" icon={<MousePointer2 size={S} />} label="Select" />
          <Small id="toolArea" icon={<Camera size={S} />} label="Snapshot" />
        </Stack>
        <Colours />
      </Group>

      <Group label="Notes">
        <Large id="newNote" icon={<StickyNote size={I} />} label="New Note" hint="A note of your own on the page you are reading." />
        <Stack>
          <Small id="goToNotes" icon={<ArrowRightToLine size={S} />} label="Notes Here" />
          <Small id="goToPlace" icon={<ArrowLeftToLine size={S} />} label="Show Place" />
          <Small id="find" icon={<BookOpen size={S} />} label="Find" />
        </Stack>
      </Group>

      <Group label="Panels">
        <Stack>
          <Small id="toggleTree" icon={<PanelLeft size={S} />} label="Project" />
          <Small id="toggleViewer" icon={<BookMarked size={S} />} label="Document" />
          <Small id="toggleNotes" icon={<PanelRight size={S} />} label="Notes" />
        </Stack>
      </Group>

      <Group label="Export">
        <Large id="exportDocx" icon={<FileType2 size={I} />} label="Word" hint="Your notes with each passage's page, paragraph and a picture of its place." />
        <Stack>
          <Small id="exportHtml" icon={<Globe size={S} />} label="Web Page" />
          <Small id="exportMarkdown" icon={<NotebookPen size={S} />} label="Markdown" />
          <Small id="exportBibtex" icon={<BookMarked size={S} />} label="BibTeX" />
        </Stack>
      </Group>

      <Group label="Help">
        <Large id="help" icon={<CircleHelp size={I} />} label="Help" />
      </Group>

      <button
        type="button"
        className="icon-btn absolute right-1 bottom-1 h-6 w-6"
        title={`Hide the ribbon (${shortcutLabel('Ctrl+F1')})`}
        aria-label="Hide the ribbon"
        onClick={() => setLayout({ ribbon: false })}
      >
        <ChevronUp size={14} />
      </button>
    </div>
  )
}
