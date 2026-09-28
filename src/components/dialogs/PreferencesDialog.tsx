import type { ReactNode } from 'react'
import { Settings as SettingsIcon } from 'lucide-react'
import type { ColorName, Settings } from '../../types'
import { isMac } from '../../lib/api'
import { COLORS, COLOR_NAMES } from '../../lib/colors'
import { closeDialog, updateSettings, useUi } from '../../store/ui'
import Modal from '../ui/Modal'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-[11.5px] font-semibold tracking-[0.06em] text-muted uppercase">{title}</h3>
      <div className="grid gap-2.5">{children}</div>
    </section>
  )
}

function Toggle({ value, onChange, title, text }: { value: boolean; onChange: (v: boolean) => void; title: string; text?: string }) {
  return (
    <label className="flex items-start gap-2.5">
      <input type="checkbox" className="mt-0.5 accent-teal-600" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-[12.5px] leading-snug">
        <span className="block font-medium">{title}</span>
        {text && <span className="text-muted">{text}</span>}
      </span>
    </label>
  )
}

/** Preferences (Settings on a Mac). Every change applies at once and is kept for next time. */
export function PreferencesDialog() {
  const s = useUi((st) => st.settings)
  if (!s) return null
  const set = (patch: Partial<Settings>) => void updateSettings(patch)
  const chooseColor = (c: ColorName) => {
    useUi.setState({ color: c })
    set({ highlightColor: c })
  }

  return (
    <Modal
      title={isMac ? 'Settings' : 'Preferences'}
      icon={<SettingsIcon size={18} />}
      width={600}
      onClose={closeDialog}
      onSubmit={closeDialog}
      footer={
        <button type="button" className="btn btn-primary" onClick={closeDialog}>
          Done
        </button>
      }
    >
      <Section title="Appearance">
        <div className="flex items-center gap-3">
          <span className="w-28 text-[12.5px] font-medium">Theme</span>
          <div className="seg" role="group" aria-label="Theme">
            {(
              [
                ['light', 'Light'],
                ['dark', 'Dark'],
                ['system', 'Same as the System'],
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={s.theme === value} onClick={() => set({ theme: value })}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <Toggle value={s.darkPages} onChange={(v) => set({ darkPages: v })} title="Dark pages in the dark theme" text="Shows PDF pages light on dark. Exports and pictures of passages are not affected." />
      </Section>

      <Section title="Projects">
        <Toggle value={s.autoSave} onChange={(v) => set({ autoSave: v })} title="Save automatically" text="Notes are saved a moment after each change. Changes to folders and files are always saved at once." />
        <Toggle value={s.openLastProject} onChange={(v) => set({ openLastProject: v })} title="Open the last project when the app starts" />
      </Section>

      <Section title="Notes">
        <div className="flex items-center gap-3">
          <span className="w-28 text-[12.5px] font-medium">Highlight colour</span>
          <div className="flex gap-1.5">
            {COLOR_NAMES.map((c) => (
              <button
                key={c}
                type="button"
                title={COLORS[c].label}
                aria-pressed={s.highlightColor === c}
                onClick={() => chooseColor(c)}
                className="h-6 w-6 rounded-full transition-transform hover:scale-110"
                style={{ background: COLORS[c].line, boxShadow: s.highlightColor === c ? `0 0 0 2px var(--panel), 0 0 0 4px ${COLORS[c].line}` : undefined }}
              />
            ))}
          </div>
        </div>
        <Toggle
          value={s.focusCommentOnAdd}
          onChange={(v) => set({ focusCommentOnAdd: v })}
          title="Start a comment when a passage is added to the notes"
          text="The cursor goes to the new note, ready for your own words."
        />
        <Toggle
          value={s.dehyphenate}
          onChange={(v) => set({ dehyphenate: v })}
          title="Join words split at the end of a line"
          text="“informa- tion” in a PDF becomes “information” in the quote."
        />
        <label className="flex items-center gap-3">
          <span className="w-28 flex-none text-[12.5px] font-medium">Your name</span>
          <input className="field" value={s.authorName} placeholder="As the author of highlights in exported PDFs" onChange={(e) => set({ authorName: e.target.value })} />
        </label>
        <label className="flex items-center gap-3">
          <span className="w-28 flex-none text-[12.5px] font-medium">Citation style</span>
          <select className="field w-auto" value={s.citationStyle} onChange={() => set({ citationStyle: 'apa' })}>
            <option value="apa">APA 7th edition</option>
          </select>
        </label>
      </Section>

      <Section title="Importing papers">
        <Toggle
          value={s.doiLookup}
          onChange={(v) => set({ doiLookup: v })}
          title="Look up a paper’s details online by its DOI"
          text="Asks Crossref for the title, authors and journal. Only the DOI is sent."
        />
        <Toggle
          value={s.renameImports}
          onChange={(v) => set({ renameImports: v })}
          title="Name papers “Author Year - Title”"
          text="Only when the details are certain, from Crossref or the publisher. The file in the project is renamed too."
        />
      </Section>
    </Modal>
  )
}
