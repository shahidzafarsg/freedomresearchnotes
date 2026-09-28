import { useEffect, useState, type ReactNode } from 'react'
import { BookOpenCheck, FilePlus2, FolderOpen, Library, X } from 'lucide-react'
import { call, openLink, WEBSITE } from '../lib/api'
import { formatDate } from '../lib/util'
import { openProject, openSampleProject } from '../store/actions'
import { openDialog, updateSettings, useUi } from '../store/ui'
import Logo from './ui/Logo'

function Action({ icon, title, text, onClick, primary }: { icon: ReactNode; title: string; text: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
        primary ? 'border-accent2 bg-sel hover:bg-sel' : 'border-line bg-panel hover:border-line2 hover:bg-hover'
      }`}
    >
      <span className={`mt-0.5 grid h-9 w-9 flex-none place-items-center rounded-lg ${primary ? 'bg-accent2 text-white dark:text-accentfg' : 'bg-panel2 text-accent'}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-[13.5px] font-semibold">{title}</span>
        <span className="block text-[12px] text-muted">{text}</span>
      </span>
    </button>
  )
}

/** What the window shows with no project open: start one, open one, or pick up a recent one. */
export default function StartScreen() {
  const recent = useUi((s) => s.settings?.recent ?? [])
  const [version, setVersion] = useState('')

  useEffect(() => {
    call<{ version: string }>('app:info')
      .then((i) => setVersion(i.version))
      .catch(() => setVersion(''))
  }, [])

  return (
    <div className="thin-scroll flex min-h-0 flex-1 items-center justify-center overflow-auto bg-bg p-8">
      <div className="grid w-full max-w-[980px] gap-10 md:grid-cols-[1.05fr_1fr]">
        <div>
          <div className="mb-6 flex items-center gap-3.5">
            <Logo size={56} />
            <div>
              <h1 className="text-[26px] leading-tight font-bold tracking-tight">
                Freedom<span className="text-accent">Research</span>Notes
              </h1>
              <p className="text-[13.5px] text-muted">Notes from your papers, each with its exact page and paragraph.</p>
            </div>
          </div>
          <div className="grid gap-2.5">
            <Action primary icon={<FilePlus2 size={18} />} title="New Project" text="A folder for your papers, web pages, pictures and notes." onClick={() => openDialog('newProject')} />
            <Action icon={<FolderOpen size={18} />} title="Open Project" text="Open a project you made before (a .frnotes file)." onClick={() => void openProject()} />
            <Action icon={<Library size={18} />} title="New Project from Zotero" text="Bring in a Zotero collection with its PDFs, details, notes and highlights." onClick={() => openDialog('zotero', { mode: 'new' })} />
            <Action icon={<BookOpenCheck size={18} />} title="Explore the Sample Project" text="A paper with highlights and notes, to see how everything works." onClick={() => void openSampleProject()} />
          </div>
        </div>

        <div className="flex min-h-0 flex-col">
          <h2 className="mb-2 px-1 text-[11.5px] font-semibold tracking-[0.08em] text-muted uppercase">Recent projects</h2>
          <div className="min-h-[220px] flex-1 rounded-xl border border-line bg-panel p-1.5">
            {recent.length === 0 ? (
              <p className="p-4 text-[12.5px] text-muted">Projects you open will be listed here.</p>
            ) : (
              recent.map((r) => (
                <div key={r.path} className="group flex items-center gap-1 rounded-lg hover:bg-hover">
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left" onClick={() => void openProject(r.path)} title={r.path}>
                    <Logo size={26} className="flex-none opacity-90" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">{r.name}</span>
                      <span className="block truncate text-[11.5px] text-muted">{r.path}</span>
                    </span>
                    <span className="flex-none text-[11px] text-faint">{formatDate(new Date(r.at).toISOString())}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn mr-1 opacity-0 group-hover:opacity-100"
                    title="Remove from this list (the project itself is not touched)"
                    onClick={() => void call('recent:remove', r.path).then(() => updateSettings({}))}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
          <p className="mt-4 px-1 text-[11.5px] text-faint">
            Free for noncommercial use.{' '}
            <button type="button" className="text-accent hover:underline" onClick={() => openLink(WEBSITE)}>
              freedomsoft.uk
            </button>
            {version && ` · Version ${version}`}
          </p>
        </div>
      </div>
    </div>
  )
}
