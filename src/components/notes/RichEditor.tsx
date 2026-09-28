import { useEffect, useRef, type ReactNode } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { Highlight } from '@tiptap/extension-highlight'
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react'
import { prompt } from '../../store/ui'
import { shortcutLabel } from '../../lib/api'

interface Props {
  value: string
  onChange: (html: string) => void
  placeholder?: string
  autoFocus?: boolean
  onBlur?: () => void
  className?: string
  /** 'inline' for a note in the Notes panel, 'full' for a note page. */
  toolbar?: 'inline' | 'full' | 'none'
}

function Btn({ on, title, onClick, children, disabled }: { on?: boolean; title: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="icon-btn h-6 w-6"
      title={title}
      aria-pressed={on}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

async function editLink(editor: Editor) {
  const current = editor.getAttributes('link').href as string | undefined
  const href = await prompt({ title: current ? 'Edit link' : 'Add a link', label: 'Web address', value: current ?? 'https://', ok: current ? 'Update' : 'Add Link' })
  if (href === null) return
  const chain = editor.chain().focus().extendMarkRange('link')
  if (!href.trim() || href.trim() === 'https://') chain.unsetLink().run()
  else chain.setLink({ href: /^[a-z]+:/i.test(href.trim()) ? href.trim() : `https://${href.trim()}` }).run()
}

function Toolbar({ editor, full }: { editor: Editor; full: boolean }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      mark: e.isActive('highlight'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  })
  const c = () => editor.chain().focus()
  return (
    <div className={`flex flex-wrap items-center gap-0.5 ${full ? 'border-b border-line bg-panel px-2 py-1' : 'mb-1'}`} role="toolbar" aria-label="Formatting">
      {full && (
        <>
          <Btn title={`Undo (${shortcutLabel('Ctrl+Z')})`} disabled={!s.undo} onClick={() => c().undo().run()}>
            <Undo2 size={14} />
          </Btn>
          <Btn title={`Redo (${shortcutLabel('Ctrl+Y')})`} disabled={!s.redo} onClick={() => c().redo().run()}>
            <Redo2 size={14} />
          </Btn>
          <span className="mx-1 h-4 w-px bg-line" />
          <Btn title="Heading 1" on={s.h1} onClick={() => c().toggleHeading({ level: 1 }).run()}>
            <Heading1 size={15} />
          </Btn>
          <Btn title="Heading 2" on={s.h2} onClick={() => c().toggleHeading({ level: 2 }).run()}>
            <Heading2 size={15} />
          </Btn>
          <Btn title="Heading 3" on={s.h3} onClick={() => c().toggleHeading({ level: 3 }).run()}>
            <Heading3 size={15} />
          </Btn>
          <span className="mx-1 h-4 w-px bg-line" />
        </>
      )}
      <Btn title={`Bold (${shortcutLabel('Ctrl+B')})`} on={s.bold} onClick={() => c().toggleBold().run()}>
        <Bold size={14} />
      </Btn>
      <Btn title={`Italic (${shortcutLabel('Ctrl+I')})`} on={s.italic} onClick={() => c().toggleItalic().run()}>
        <Italic size={14} />
      </Btn>
      <Btn title={`Underline (${shortcutLabel('Ctrl+U')})`} on={s.underline} onClick={() => c().toggleUnderline().run()}>
        <Underline size={14} />
      </Btn>
      {full && (
        <>
          <Btn title="Strikethrough" on={s.strike} onClick={() => c().toggleStrike().run()}>
            <Strikethrough size={14} />
          </Btn>
          <Btn title="Code" on={s.code} onClick={() => c().toggleCode().run()}>
            <Code size={14} />
          </Btn>
        </>
      )}
      <Btn title="Highlight" on={s.mark} onClick={() => c().toggleHighlight().run()}>
        <Highlighter size={14} />
      </Btn>
      <span className="mx-1 h-4 w-px bg-line" />
      <Btn title="Bulleted list" on={s.bullet} onClick={() => c().toggleBulletList().run()}>
        <List size={14} />
      </Btn>
      <Btn title="Numbered list" on={s.ordered} onClick={() => c().toggleOrderedList().run()}>
        <ListOrdered size={14} />
      </Btn>
      <Btn title="Quotation" on={s.quote} onClick={() => c().toggleBlockquote().run()}>
        <Quote size={14} />
      </Btn>
      <Btn title="Link" on={s.link} onClick={() => void editLink(editor)}>
        <Link2 size={14} />
      </Btn>
      {full && (
        <Btn title="Clear formatting" onClick={() => c().unsetAllMarks().clearNodes().run()}>
          <RemoveFormatting size={14} />
        </Btn>
      )}
    </div>
  )
}

/** Rich text for the user's own words: bold, italic, lists, quotations, links and highlights. */
export default function RichEditor({ value, onChange, placeholder = 'Write here…', autoFocus, onBlur, className = '', toolbar = 'inline' }: Props) {
  const change = useRef(onChange)
  change.current = onChange
  const blur = useRef(onBlur)
  blur.current = onBlur

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
        codeBlock: false,
      }),
      Placeholder.configure({ placeholder }),
      Highlight,
    ],
    content: value || '',
    autofocus: autoFocus ? 'end' : false,
    editorProps: { attributes: { spellcheck: 'true' } },
    onUpdate: ({ editor: e }) => change.current(e.isEmpty ? '' : e.getHTML()),
    onBlur: () => blur.current?.(),
  })

  // Changes made elsewhere (Undo after a delete, another view of the same note).
  useEffect(() => {
    if (!editor || editor.isFocused) return
    const current = editor.isEmpty ? '' : editor.getHTML()
    if ((value || '') !== current) editor.commands.setContent(value || '', { emitUpdate: false })
  }, [value, editor])

  if (!editor) return null
  return (
    <div className={`rich ${className}`}>
      {toolbar !== 'none' && <Toolbar editor={editor} full={toolbar === 'full'} />}
      <EditorContent editor={editor} className={toolbar === 'full' ? 'page-editor thin-scroll min-h-0 flex-1 overflow-auto' : ''} />
    </div>
  )
}
