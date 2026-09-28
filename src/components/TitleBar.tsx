import { useCallback, useRef, useState } from 'react'
import { MENUS, resolveItems } from '../menus'
import { isMac } from '../lib/api'
import { useProject } from '../store/project'
import { useUi } from '../store/ui'
import PopupMenu from './ui/PopupMenu'
import SearchBox from './SearchBox'
import Logo from './ui/Logo'

/**
 * The title bar: the menus (on Windows; a Mac has its own menu bar), the
 * project's name, and the search for the whole project in the middle. Windows
 * draws its window buttons over the right end, a Mac its traffic lights over
 * the left.
 */
export default function TitleBar() {
  const [open, setOpen] = useState<{ index: number; x: number; y: number } | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  // The open menu shows what is checked and enabled now.
  useUi((s) => s.settings)
  useUi((s) => s.layout)
  useUi((s) => s.tool)
  useUi((s) => s.color)
  useUi((s) => s.viewer)
  useUi((s) => s.selection)
  useProject((s) => s.manifest)

  const openAt = (index: number) => {
    const el = bar.current?.querySelectorAll<HTMLElement>('[data-menu-trigger]')[index]
    if (!el) return
    const r = el.getBoundingClientRect()
    setOpen({ index, x: r.left, y: r.bottom + 2 })
  }
  const close = useCallback(() => setOpen(null), [])
  const ignore = useCallback(() => bar.current, [])

  return (
    <header
      className="titlebar drag grid flex-none items-center"
      // The search sits in the middle when there is room, and moves aside for the menus when there is not.
      style={{ gridTemplateColumns: 'minmax(max-content, 1fr) auto minmax(0, 1fr)', paddingLeft: isMac ? 80 : 10, paddingRight: isMac ? 12 : 146 }}
    >
      <div className="flex items-center gap-1 pr-3">
        {!isMac && <Logo size={18} className="mr-1.5 flex-none" />}
        {!isMac && (
          <nav ref={bar} className="no-drag flex items-center" aria-label="Menu bar">
            {MENUS.map((m, i) => (
              <button
                key={m.id}
                type="button"
                data-menu-trigger
                className={`menu-trigger ${open?.index === i ? 'open' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  if (open?.index === i) setOpen(null)
                  else openAt(i)
                }}
                onMouseEnter={() => {
                  if (open && open.index !== i) openAt(i)
                }}
              >
                {m.label}
              </button>
            ))}
          </nav>
        )}
      </div>
      <SearchBox />
      <div />
      {open && (
        <PopupMenu
          key={open.index}
          items={resolveItems(MENUS[open.index].items)}
          x={open.x}
          y={open.y}
          onClose={close}
          ignore={ignore}
          onSide={(dir) => openAt((open.index + dir + MENUS.length) % MENUS.length)}
        />
      )}
    </header>
  )
}
