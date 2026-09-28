import { Camera, ExternalLink, Globe, Info } from 'lucide-react'
import type { Item } from '../../types'
import { openLink } from '../../lib/api'
import { formatDate } from '../../lib/util'
import { displayTitle } from '../../lib/citation'
import { captureWebItem } from '../../store/actions'
import { openDialog, useUi } from '../../store/ui'

/** A website kept as a link: open it, or capture it as a PDF to read and quote here. */
export default function WebCard({ item }: { item: Item }) {
  const busy = useUi((s) => s.busy)
  const url = item.meta?.url ?? ''
  return (
    <div className="thin-scroll flex min-h-0 flex-1 items-start justify-center overflow-auto p-10">
      <div className="w-full max-w-xl rounded-2xl border border-line bg-panel p-7 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-sel text-accent">
            <Globe size={22} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-semibold">{displayTitle(item)}</h2>
            <p className="truncate text-[12.5px] text-muted">{url}</p>
          </div>
        </div>
        <dl className="mb-5 grid grid-cols-[110px_1fr] gap-y-1.5 text-[12.5px]">
          <dt className="text-muted">Website</dt>
          <dd>{item.meta?.publication || (url ? new URL(url).hostname : '')}</dd>
          <dt className="text-muted">Accessed</dt>
          <dd>{formatDate(item.meta?.accessed, true) || 'Not recorded'}</dd>
        </dl>
        <p className="mb-5 text-[13px] leading-relaxed text-fg2">
          This website is kept as a link. Capture it to keep a PDF of the page as it is today, with its address and the date on every page, so it can be highlighted and quoted like a paper,
          and so it stays on record if the page changes.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={!!busy || !url} onClick={() => void captureWebItem(item.id)}>
            <Camera size={15} /> Capture as PDF
          </button>
          <button type="button" className="btn" disabled={!url} onClick={() => openLink(url)}>
            <ExternalLink size={15} /> Open in Browser
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => openDialog('details', { id: item.id })}>
            <Info size={15} /> Details
          </button>
        </div>
      </div>
    </div>
  )
}
