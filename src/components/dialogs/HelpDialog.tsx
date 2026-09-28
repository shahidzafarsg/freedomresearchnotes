import { useState, type ReactNode } from 'react'
import { CircleHelp } from 'lucide-react'
import { commands } from '../../commands'
import { MENUS } from '../../menus'
import { isMac, shortcutLabel } from '../../lib/api'
import { closeDialog } from '../../store/ui'
import Modal from '../ui/Modal'

type Props = Record<string, unknown>

const K = ({ children }: { children: string }) => <kbd>{shortcutLabel(children)}</kbd>

const PREFS = isMac ? 'Settings' : 'Preferences'
const FILES = isMac ? 'Finder' : 'Explorer'

const TOPICS: { id: string; title: string; body: () => ReactNode }[] = [
  {
    id: 'start',
    title: 'Getting started',
    body: () => (
      <>
        <h3>Getting started</h3>
        <p>FreedomResearchNotes keeps the papers you read and the notes you take from them together, and remembers exactly where each note came from.</p>
        <ol>
          <li>
            <b>Make a project</b> with File, New Project. A project is a folder on your computer that holds everything: your papers, web pages and pictures, your notes, and a picture of
            each passage you quote.
          </li>
          <li>
            <b>Import papers</b> with Insert, PDF Documents (<K>Ctrl+I</K>), by dragging PDFs onto the project panel, or by right-clicking a folder and choosing Import PDF. Each file
            is copied into the project, so it keeps working wherever you move the project.
          </li>
          <li>
            <b>Read and highlight.</b> Select text in the paper and choose Highlight, Highlight and Add to Notes, or Add to Notes from the bar that appears, from the right-click
            menu, or from the ribbon.
          </li>
          <li>
            <b>Write your notes</b> in the Notes panel on the right. Every passage shows its page and paragraph; click the place to see it in the paper again.
          </li>
          <li>
            <b>Export</b> with File, Export (<K>Ctrl+E</K>) to Word, a web page, Markdown or BibTeX, with the document, title, authors, page and a picture of every passage.
          </li>
        </ol>
        <p>Help, Open the Sample Project shows a paper with highlights and notes already made.</p>
      </>
    ),
  },
  {
    id: 'reading',
    title: 'Reading and highlighting',
    body: () => (
      <>
        <h3>Reading and highlighting</h3>
        <p>Select text in a PDF or web page, then choose what to do with it:</p>
        <ul>
          <li>
            <b>Highlight</b> (<K>Ctrl+H</K>) marks the passage on the page only.
          </li>
          <li>
            <b>Highlight and Add to Notes</b> (<K>Ctrl+Shift+H</K>) marks it and adds it to your notes, ready for a comment.
          </li>
          <li>
            <b>Add to Notes</b> (<K>Ctrl+Shift+A</K>) adds it to your notes without marking the page.
          </li>
        </ul>
        <p>
          The same commands are on the bar above a selection and on the right-click menu. To do one of them every time you select text, choose it as the tool in the ribbon’s Annotate
          group. <b>Snapshot of an Area</b> takes a picture of a figure, table or equation: drag a box around it.
        </p>
        <p>
          Choose the highlight colour in the ribbon. What each colour means in a project, such as yellow for key findings, can be set in File, Project Properties. Right-click a
          highlight to change its colour, add it to your notes or remove it.
        </p>
        <p>
          Zoom with <K>Ctrl+=</K> and <K>Ctrl+-</K>, or hold <K>Ctrl</K> and turn the mouse wheel. <K>Ctrl+2</K> fits the width of the page, <K>Ctrl+0</K> the whole page. Find words
          in the document with <K>Ctrl+F</K>.
        </p>
      </>
    ),
  },
  {
    id: 'notes',
    title: 'Notes',
    body: () => (
      <>
        <h3>Notes</h3>
        <p>
          Each note in the Notes panel shows the passage, its place (page, paragraph and section) and your own words below it. Click a note’s text to write in it; the toolbar gives
          bold, italic, lists, quotes and links. Notes are saved as you type.
        </p>
        <ul>
          <li>
            <b>Your own notes:</b> Insert, New Note (<K>Ctrl+N</K>) adds a note to the open document on the page you are reading. Right-click a page and choose Add a Note Here to pin
            one to a spot.
          </li>
          <li>
            <b>Tags</b> group notes across papers. Add them at the bottom of a note, and filter by them at the top of the panel.
          </li>
          <li>
            <b>Filters</b> show only some colours or tags, or also the highlights that are not in your notes.
          </li>
          <li>
            <b>Copy with Citation</b> (right-click a note) copies the quote with its citation, such as (Smith &amp; Jones, 2021, p. 5), ready to paste into Word.
          </li>
          <li>
            <b>Note pages</b> (Insert, New Note Page) hold notes of your own, or notes from a printed book or a lecture. Drag notes from the Notes panel onto a note page to quote them
            there with their citations.
          </li>
          <li>
            Select a folder to see the notes of every source in it, grouped by source.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'sync',
    title: 'Between notes and pages',
    body: () => (
      <>
        <h3>Moving between notes and pages</h3>
        <ul>
          <li>
            <b>Double-click a note</b>, or click its place (the page chip), to show its passage in the document. The passage flashes so it is easy to spot.
          </li>
          <li>
            <b>Double-click in the document</b> to show the note nearest to that place in the Notes panel.
          </li>
          <li>
            The two <b>arrows</b> between the document and the Notes panel do the same: the right arrow shows the notes for the place you are reading (<K>Alt+Right</K>), the left
            arrow shows the place of the selected note (<K>Alt+Left</K>).
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'organise',
    title: 'Organising a project',
    body: () => (
      <>
        <h3>Organising a project</h3>
        <ul>
          <li>
            <b>Folders:</b> Insert, New Folder (<K>Ctrl+Shift+D</K>), or right-click a folder and choose New Folder. Folders can hold folders.
          </li>
          <li>
            <b>Moving:</b> drag sources and folders in the project panel. Hold <K>Ctrl</K> or <K>Shift</K> to select several first.
          </li>
          <li>
            <b>Renaming:</b> select and press <K>F2</K>, or right-click and choose Rename. The file in the project folder is renamed too.
          </li>
          <li>
            <b>Deleting:</b> <K>Del</K> moves things to the project’s Trash, at the bottom of the project panel, with their notes. Restore puts them back where they were. Delete for
            Good removes them from the project and moves their files to the {isMac ? 'Bin' : 'Recycle Bin'} of your computer.
          </li>
          <li>
            <b>Details:</b> right-click a source and choose Details to fill in its title, authors, year and journal, or paste its DOI and press Look Up. Citations, the reference list
            and BibTeX use them.
          </li>
        </ul>
        <p>Folders that you drag onto the window from {FILES} are imported with everything in them, as folders of the project.</p>
      </>
    ),
  },
  {
    id: 'search',
    title: 'Searching',
    body: () => (
      <>
        <h3>Searching</h3>
        <p>
          The search box at the top of the window (<K>Ctrl+Shift+F</K>) searches the whole project at once: the names and details of sources, your notes and quotes, and the text of
          every PDF and web page. Choose a result to open it at the right page with the words found.
        </p>
        <p>
          Put words in quotation marks to find them together, such as “deep learning”. <K>Ctrl+F</K> finds words in the open document only.
        </p>
        <p>The first time a project is opened its documents are read so they can be searched; the status bar shows the progress.</p>
      </>
    ),
  },
  {
    id: 'web',
    title: 'Websites, pages and pictures',
    body: () => (
      <>
        <h3>Websites, web pages and pictures</h3>
        <ul>
          <li>
            <b>Website</b> (<K>Ctrl+L</K>) adds a page from the internet. With “Keep a PDF of the page” ticked, the page is saved as a PDF with its address at the top and the date
            and time at the bottom of every page, so it can be quoted even if the website changes later.
          </li>
          <li>
            <b>Web pages</b> saved from a browser (.html) can be imported, highlighted and quoted like a paper; the paragraph of each passage is recorded.
          </li>
          <li>
            <b>Pictures</b> can be imported too. Drag a box on a picture to note a part of it.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'zotero',
    title: 'Zotero',
    body: () => (
      <>
        <h3>Zotero</h3>
        <p>
          File, New Project from Zotero makes a project from your Zotero library or one of its collections. Insert, From Zotero brings Zotero items into the open project.
        </p>
        <ul>
          <li>Collections become folders, and each item keeps its details for citations.</li>
          <li>Its PDFs are copied into the project. Zotero’s notes become notes, and highlights made in Zotero’s PDF reader appear on the same words, in the nearest colour.</li>
          <li>Zotero’s library is only read, never changed, and Zotero can stay open.</li>
        </ul>
        <p>
          FreedomResearchNotes finds Zotero’s data folder on its own, including one moved to another place in Zotero’s settings. If it is somewhere else, such as a copy from another
          computer, choose it with Choose Folder: it is the folder with zotero.sqlite and a storage folder in it. PDFs that Zotero keeps online only are listed as not found; open them
          in Zotero once, then import again.
        </p>
      </>
    ),
  },
  {
    id: 'export',
    title: 'Exporting',
    body: () => (
      <>
        <h3>Exporting</h3>
        <p>File, Export (<K>Ctrl+E</K>) exports the whole project, a folder or one source. Each passage comes with its document, title, authors, page and paragraph.</p>
        <ul>
          <li>
            <b>Word document</b> (.docx): one file with a picture of each passage in its place, your comments, and a reference list.
          </li>
          <li>
            <b>Web page</b> (.html): a page with a folder beside it for its pictures and style. It opens in any browser and prints well.
          </li>
          <li>
            <b>Markdown</b> (.md): for Obsidian and other Markdown editors, with a folder of pictures beside it.
          </li>
          <li>
            <b>BibTeX</b> (.bib): one entry per source for LaTeX, Zotero or JabRef, with your notes in each entry’s annote field.
          </li>
          <li>
            <b>PDF with highlights</b>: a copy of a PDF with your highlights and comments written into it, for any PDF reader.
          </li>
        </ul>
        <p>Exports are saved in the project’s exports folder unless you choose another place.</p>
      </>
    ),
  },
  {
    id: 'files',
    title: 'Where things are kept',
    body: () => (
      <>
        <h3>Where things are kept</h3>
        <p>A project is an ordinary folder. Inside it:</p>
        <ul>
          <li>
            <b>Project name.frnotes</b>: the project file, with its folders and the details of each source. Double-click it to open the project.
          </li>
          <li>
            <b>pdfs</b>, <b>web</b> and <b>images</b>: the documents you imported.
          </li>
          <li>
            <b>notes</b>: your notes, one file for each source.
          </li>
          <li>
            <b>screenshots</b>: the picture of each passage, one folder for each source.
          </li>
          <li>
            <b>exports</b>: what you export.
          </li>
        </ul>
        <p>
          Notes are saved automatically a moment after each change; this can be turned off in {PREFS}, and then File, Save (<K>Ctrl+S</K>) saves them. To back up a project or move it
          to another computer, copy its whole folder. File, Save Project As makes a copy of the project in a new folder.
        </p>
      </>
    ),
  },
  {
    id: 'keys',
    title: 'Keyboard shortcuts',
    body: () => (
      <>
        <h3>Keyboard shortcuts</h3>
        {MENUS.map((menu) => {
          const rows = collect(menu.items)
          if (!rows.length) return null
          return (
            <div key={menu.id} className="mb-3">
              <h4>{menu.label}</h4>
              <table className="w-full text-[12.5px]">
                <tbody>
                  {rows.map(([label, key]) => (
                    <tr key={label} className="border-b border-line">
                      <td className="py-1 pr-3">{label.replace(/…$/, '')}</td>
                      <td className="w-40 py-1 text-right">
                        <kbd>{shortcutLabel(key)}</kbd>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        })}
        <h4>In the project panel</h4>
        <p>
          <K>F2</K> renames, <K>Del</K> moves to the Trash, the arrow keys move between items and open or close folders, and <K>Enter</K> opens the selected item.
        </p>
      </>
    ),
  },
]

type MenuEntry = (typeof MENUS)[number]['items'][number]

/** Every command with a shortcut in a menu, with its label. */
function collect(items: MenuEntry[]): [string, string][] {
  const out: [string, string][] = []
  for (const it of items) {
    if (typeof it === 'string') {
      const c = commands[it]
      if (c?.shortcut && it !== 'devtools') out.push([c.label, c.shortcut])
    } else if (typeof it === 'object' && 'items' in it) out.push(...collect(it.items))
  }
  return out
}

/** Help: short topics on each part of the app, and the keyboard shortcuts. */
export function HelpDialog({ props }: { props: Props }) {
  const [topic, setTopic] = useState(() => (TOPICS.some((t) => t.id === props.topic) ? String(props.topic) : 'start'))
  const current = TOPICS.find((t) => t.id === topic) ?? TOPICS[0]
  return (
    <Modal
      title="Help"
      icon={<CircleHelp size={18} />}
      width={860}
      onClose={closeDialog}
      footer={
        <button type="button" className="btn btn-primary" onClick={closeDialog}>
          Close
        </button>
      }
    >
      <div className="flex h-[min(520px,calc(100vh-200px))] gap-5">
        <nav className="thin-scroll w-48 flex-none overflow-auto border-r border-line pr-3" aria-label="Help topics">
          {TOPICS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={t.id === topic ? 'page' : undefined}
              onClick={() => setTopic(t.id)}
              className={`mb-0.5 block w-full rounded-md px-2.5 py-1.5 text-left text-[12.5px] ${t.id === topic ? 'bg-sel font-semibold text-fg' : 'text-fg2 hover:bg-hover'}`}
            >
              {t.title}
            </button>
          ))}
        </nav>
        <article key={current.id} className="help-body selectable thin-scroll min-w-0 flex-1 overflow-auto pr-2 text-[13px]">
          {current.body()}
        </article>
      </div>
    </Modal>
  )
}
