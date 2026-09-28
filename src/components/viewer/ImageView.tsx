import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Camera, StickyNote, Trash2 } from 'lucide-react'
import type { Entry, Item } from '../../types'
import { COLORS } from '../../lib/colors'
import { canvasToPng } from '../../lib/util'
import { type ViewerApi, viewerBus } from '../../lib/viewerBus'
import { addEntry, updateEntry, useProject } from '../../store/project'
import { deleteEntry, makeEntry, saveScreenshot } from '../../store/actions'
import { requestFocus, showContextMenu, toast, useUi } from '../../store/ui'
import { ZoomControl } from './ViewerTools'

const IDLE_VIEWER = { kind: null, page: 0, pages: 0, zoom: 100, canZoom: false, canAnnotate: false, hasSelection: false }
const fileUrl = (rel: string) => `frnfile://project/${rel.split('/').map(encodeURIComponent).join('/')}`

/** A picture: drag over any part of it to keep that part, with your notes on it. */
export default function ImageView({ item }: { item: Item }) {
  const img = useRef<HTMLImageElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(true)
  const [zoom, setZoom] = useState(100)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [band, setBand] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const entries = useProject((s) => s.notes[item.id]?.entries ?? [])
  const activeEntryId = useUi((s) => s.activeEntryId)
  const navRequest = useUi((s) => s.navRequest)

  const scale = fit && natural && scroller.current ? Math.min(1, (scroller.current.clientWidth - 48) / natural.w) : zoom / 100
  useEffect(() => {
    useUi.setState((s) => ({ viewer: { ...s.viewer, zoom: scale * 100 } }))
  }, [scale])

  const crop = useCallback(async (box: { x: number; y: number; w: number; h: number }) => {
    const el = img.current
    if (!el) throw new Error('The picture is not loaded.')
    const canvas = document.createElement('canvas')
    const sx = box.x * el.naturalWidth
    const sy = box.y * el.naturalHeight
    const sw = Math.max(1, box.w * el.naturalWidth)
    const sh = Math.max(1, box.h * el.naturalHeight)
    canvas.width = Math.round(sw)
    canvas.height = Math.round(sh)
    canvas.getContext('2d')!.drawImage(el, sx, sy, sw, sh, 0, 0, sw, sh)
    return canvasToPng(canvas)
  }, [])

  const addArea = async (box: { x: number; y: number; w: number; h: number }) => {
    const entry = makeEntry({ kind: 'area', highlight: true, listed: true, anchor: { type: 'image', rect: box } })
    addEntry(item.id, entry)
    requestFocus(entry, true)
    try {
      updateEntry(item.id, entry.id, { screenshot: await saveScreenshot(item, entry, await crop(box)) })
    } catch {
      toast('The picture of that area could not be saved.', { tone: 'error' })
    }
  }

  const goToEntry = useCallback((entry: Entry) => {
    const a = entry.anchor
    if (a?.type !== 'image' || !stage.current || !scroller.current) return
    const h = stage.current.clientHeight
    const w = stage.current.clientWidth
    scroller.current.scrollTo({ top: a.rect.y * h - scroller.current.clientHeight * 0.3, left: a.rect.x * w - 40, behavior: 'smooth' })
    setFlash(entry.id)
    setTimeout(() => setFlash(null), 1600)
  }, [])

  useEffect(() => {
    if (!navRequest || navRequest.itemId !== item.id) return
    const entry = entries.find((e) => e.id === navRequest.entryId)
    if (entry) goToEntry(entry)
    useUi.setState({ navRequest: null })
  }, [navRequest, entries, item.id, goToEntry])

  useEffect(() => {
    const api: ViewerApi = {
      itemId: item.id,
      goToEntry,
      entryHere: () => entries.find((e) => e.listed && e.anchor?.type === 'image') ?? entries.find((e) => e.listed) ?? null,
      applySelection: async () => false,
      hasSelection: () => false,
      zoomIn: () => (setFit(false), setZoom((z) => Math.min(800, Math.round(z * 1.25)))),
      zoomOut: () => (setFit(false), setZoom((z) => Math.max(10, Math.round(z / 1.25)))),
      setZoom: (z) => {
        if (z === 'page-width' || z === 'page-fit') setFit(true)
        else {
          setFit(false)
          setZoom(z === 'actual' ? 100 : Math.round(z * 100))
        }
      },
    }
    viewerBus.set(api)
    useUi.setState((s) => ({ viewer: { ...s.viewer, kind: 'image', canZoom: true, canAnnotate: false, page: 0, pages: 0 } }))
    return () => {
      viewerBus.clear(api)
      useUi.setState({ viewer: IDLE_VIEWER })
    }
  }, [item.id, entries, goToEntry])

  const point = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect()
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }
  }

  const entryAt = (p: { x: number; y: number }) =>
    [...entries].reverse().find((e) => e.anchor?.type === 'image' && p.x >= e.anchor.rect.x && p.x <= e.anchor.rect.x + e.anchor.rect.w && p.y >= e.anchor.rect.y && p.y <= e.anchor.rect.y + e.anchor.rect.h)

  const onMouseDown = (e: ReactMouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    const start = point(e)
    let moved = false
    const move = (ev: MouseEvent) => {
      const p = point(ev)
      moved = true
      setBand({ x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) })
    }
    const up = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setBand(null)
      const p = point(ev)
      const box = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }
      if (moved && box.w > 0.01 && box.h > 0.01) void addArea(box)
      else {
        const hit = entryAt(start)
        if (hit) requestFocus(hit)
      }
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 flex-none items-center gap-2 border-b border-line bg-panel px-3">
        <Camera size={15} className="text-accent" />
        <span className="text-[12px] text-muted">Drag over any part of the picture to keep it in your notes. Double-click a marked area to see its note.</span>
        <span className="flex-1" />
        {natural && (
          <span className="text-[11.5px] text-faint tabular-nums">
            {natural.w} × {natural.h}
          </span>
        )}
        <ZoomControl
          zoom={scale * 100}
          onZoom={(v) => {
            if (v === 'page-width' || v === 'page-fit') setFit(true)
            else {
              setFit(false)
              setZoom((z) => (v === 'in' ? Math.min(800, Math.round((fit ? scale * 100 : z) * 1.25)) : v === 'out' ? Math.max(10, Math.round((fit ? scale * 100 : z) / 1.25)) : v === 'actual' ? 100 : Math.round(v * 100)))
            }
          }}
        />
      </div>
      <div ref={scroller} className="thin-scroll min-h-0 flex-1 overflow-auto bg-canvas p-6">
        <div
          ref={stage}
          className="relative mx-auto cursor-crosshair bg-white shadow-md select-none"
          style={natural ? { width: natural.w * scale, height: natural.h * scale } : undefined}
          onMouseDown={onMouseDown}
          onDoubleClick={(e) => {
            const hit = entryAt(point(e))
            if (hit) requestFocus(hit)
            else toast('There are no notes on this part of the picture.', { ms: 2200 })
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            const hit = entryAt(point(e))
            const p = point(e)
            showContextMenu(e.clientX, e.clientY, [
              ...(hit
                ? [
                    { label: 'Show in Notes', icon: <StickyNote size={14} />, onClick: () => requestFocus(hit) },
                    { label: 'Delete Note', icon: <Trash2 size={14} />, danger: true, onClick: () => deleteEntry(item.id, hit.id) },
                  ]
                : [
                    {
                      label: 'Add a Note Here',
                      icon: <StickyNote size={14} />,
                      onClick: () => void addArea({ x: Math.max(0, p.x - 0.1), y: Math.max(0, p.y - 0.1), w: 0.2, h: 0.2 }),
                    },
                  ]),
            ])
          }}
        >
          <img
            ref={img}
            src={fileUrl(item.file!)}
            crossOrigin="anonymous"
            alt={item.name}
            draggable={false}
            className="block h-full w-full"
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          />
          {entries.map((e) =>
            e.anchor?.type === 'image' ? (
              <div
                key={e.id}
                className={`frn-mark area pointer-events-none absolute ${e.id === activeEntryId ? 'active' : ''} ${e.id === flash ? 'flash' : ''}`}
                style={{
                  left: `${e.anchor.rect.x * 100}%`,
                  top: `${e.anchor.rect.y * 100}%`,
                  width: `${e.anchor.rect.w * 100}%`,
                  height: `${e.anchor.rect.h * 100}%`,
                  ['--mark-line' as string]: COLORS[e.color].line,
                }}
              />
            ) : null,
          )}
          {band && <div className="frn-rubber" style={{ left: `${band.x * 100}%`, top: `${band.y * 100}%`, width: `${band.w * 100}%`, height: `${band.h * 100}%` }} />}
        </div>
      </div>
    </div>
  )
}
