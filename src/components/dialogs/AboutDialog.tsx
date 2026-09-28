import { useEffect, useState } from 'react'
import { Copy, Download, Globe, MessageSquareWarning } from 'lucide-react'
import { DOWNLOADS, ISSUES, WEBSITE, call, openLink } from '../../lib/api'
import { copyText } from '../../lib/util'
import { closeDialog, toast } from '../../store/ui'
import Logo from '../ui/Logo'
import Modal from '../ui/Modal'

export const LICENCE_NAME = 'PolyForm Strict License 1.0.0'
export const COPYRIGHT = 'Copyright © 2026 Shahid Zafar (freedomsoft.uk)'
export const DEVELOPER = 'Shahid Zafar, Multimedia University, Malaysia'

interface AppInfo {
  version: string
  platform: string
  arch: string
  electron: string
  chrome: string
  node: string
}

const PLATFORM_NAMES: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }

type Tab = 'about' | 'licence' | 'notices'

/** About FreedomResearchNotes: the version, who made it, and the licence and notices in full. */
export function AboutDialog() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [tab, setTab] = useState<Tab>('about')
  const [texts, setTexts] = useState<Partial<Record<Tab, string>>>({})

  useEffect(() => {
    call<AppInfo>('app:info')
      .then(setInfo)
      .catch(() => setInfo(null))
  }, [])

  useEffect(() => {
    if (tab === 'about' || texts[tab] !== undefined) return
    call<string>('app:readResource', tab === 'licence' ? 'license' : 'notices')
      .then((text) => setTexts((t) => ({ ...t, [tab]: text })))
      .catch(() => setTexts((t) => ({ ...t, [tab]: 'This document is not included in this copy of the app. It is on freedomsoft.uk.' })))
  }, [tab, texts])

  const versionLine = info ? `Version ${info.version} (${PLATFORM_NAMES[info.platform] ?? info.platform} ${info.arch})` : 'Version'
  const technical = info ? `FreedomResearchNotes ${info.version}, ${PLATFORM_NAMES[info.platform] ?? info.platform} ${info.arch}, Electron ${info.electron}, Chromium ${info.chrome}, Node ${info.node}` : ''

  return (
    <Modal
      title="About FreedomResearchNotes"
      width={600}
      onClose={closeDialog}
      onSubmit={closeDialog}
      footer={
        <button type="button" className="btn btn-primary" onClick={closeDialog}>
          Close
        </button>
      }
    >
      <div className="seg mb-4" role="tablist" aria-label="About">
        {(
          [
            ['about', 'About'],
            ['licence', 'Licence'],
            ['notices', 'Third-Party Notices'],
          ] as const
        ).map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} aria-pressed={tab === value} onClick={() => setTab(value)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'about' ? (
        <div className="pb-2">
          <div className="mb-5 flex items-center gap-4">
            <Logo size={72} />
            <div className="min-w-0">
              <h3 className="text-[22px] leading-tight font-bold tracking-tight">
                Freedom<span className="text-accent">Research</span>Notes
              </h3>
              <p className="selectable text-[13px] text-fg2">{versionLine}</p>
              <p className="text-[12.5px] text-muted">Research notes from your papers, each with its exact page and paragraph.</p>
            </div>
          </div>

          <dl className="selectable mb-5 grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 rounded-lg border border-line bg-panel2 px-4 py-3 text-[12.5px]">
            <dt className="text-muted">Developed by</dt>
            <dd className="font-medium">{DEVELOPER}</dd>
            <dt className="text-muted">Licence</dt>
            <dd>
              <button type="button" className="font-medium text-accent hover:underline" onClick={() => setTab('licence')}>
                {LICENCE_NAME}
              </button>
            </dd>
            <dt className="text-muted">Copyright</dt>
            <dd>{COPYRIGHT}</dd>
          </dl>

          <p className="mb-4 text-[12.5px] leading-relaxed text-fg2">
            You may use FreedomResearchNotes free of charge for noncommercial purposes, such as study, research and teaching, including at a university, school or charity. The licence
            does not permit selling the app, sharing copies of it, or changing it. The full terms are under Licence.
          </p>

          <div className="mb-4 flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={() => openLink(WEBSITE)}>
              <Globe size={13} /> freedomsoft.uk
            </button>
            <button type="button" className="btn btn-sm" onClick={() => openLink(DOWNLOADS)}>
              <Download size={13} /> Downloads and Updates
            </button>
            <button type="button" className="btn btn-sm" onClick={() => openLink(ISSUES)}>
              <MessageSquareWarning size={13} /> Report a Problem
            </button>
          </div>

          {technical && (
            <div className="flex items-center gap-2 text-[11.5px] text-faint">
              <span className="selectable min-w-0 flex-1">{technical}</span>
              <button
                type="button"
                className="icon-btn h-6 w-6"
                title="Copy the version details, for a problem report"
                onClick={() => void copyText(technical).then(() => toast('Version details copied', { tone: 'success', ms: 1500 }))}
              >
                <Copy size={12} />
              </button>
            </div>
          )}
        </div>
      ) : (
        <pre className="selectable thin-scroll h-[360px] overflow-auto rounded-lg border border-line bg-panel2 p-3.5 font-sans text-[12px] leading-relaxed whitespace-pre-wrap text-fg2">
          {texts[tab] ?? 'Loading…'}
        </pre>
      )}
    </Modal>
  )
}
