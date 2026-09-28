import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import type { MenuItem } from '../../store/ui'
import { shortcutLabel } from '../../lib/api'

interface Props {
  items: MenuItem[]
  x: number
  y: number
  onClose: () => void
  /** For a submenu: the left edge of its parent, to open leftwards when there is no room. */
  flipX?: number
  /** Elements whose clicks do not close the menu, such as the menu bar. */
  ignore?: () => HTMLElement | null
  /** Arrow keys past the ends move to the next menu in the menu bar. */
  onSide?: (dir: 1 | -1) => void
  level?: number
}

/**
 * A menu: from the menu bar, from a right click, or from a button. It stays
 * inside the window, opens submenus on hover or with the right arrow, and is
 * worked from the keyboard like a native menu.
 */
export default function PopupMenu({ items, x, y, onClose, flipX, ignore, onSide, level = 0 }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y, ready: false })
  const [hot, setHot] = useState(-1)
  const [sub, setSub] = useState<{ index: number; x: number; y: number; flip: number } | null>(null)
  const subTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    let left = x
    let top = y
    if (left + width > window.innerWidth - 6) left = flipX !== undefined ? Math.max(6, flipX - width + 4) : Math.max(6, window.innerWidth - width - 6)
    if (top + height > window.innerHeight - 6) top = Math.max(6, window.innerHeight - height - 6)
    setPos({ left, top, ready: true })
  }, [x, y, flipX])

  useEffect(() => {
    if (level > 0) return
    ref.current?.focus()
    const down = (e: MouseEvent) => {
      const target = e.target as Node
      if (target instanceof Element && target.closest('[data-popup-menu]')) return
      if (ignore?.()?.contains(target)) return
      onClose()
    }
    const blur = () => onClose()
    window.addEventListener('mousedown', down, true)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', blur)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('resize', blur)
    }
  }, [level, onClose, ignore])

  const choose = (item: MenuItem) => {
    if (item.disabled || item.separator) return
    if (item.items) return
    onClose()
    // After the menu has gone, so a dialog it opens gets the focus.
    setTimeout(() => item.onClick?.(), 0)
  }

  const openSub = (index: number, el: HTMLElement | null) => {
    if (!el) return
    const r = el.getBoundingClientRect()
    setSub({ index, x: r.right - 3, y: r.top - 6, flip: r.left })
  }

  const move = (dir: 1 | -1) => {
    const n = items.length
    for (let i = 1; i <= n; i++) {
      const next = (hot + dir * i + n * 2) % n
      if (!items[next].separator && !items[next].disabled) {
        setHot(next)
        return
      }
    }
  }

  return (
    <>
      <div
        ref={ref}
        data-popup-menu
        role="menu"
        tabIndex={-1}
        className="menu fixed z-[130] outline-none"
        style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'ArrowDown') move(1)
          else if (e.key === 'ArrowUp') move(-1)
          else if (e.key === 'Escape') onClose()
          else if (e.key === 'ArrowRight') {
            const item = items[hot]
            if (item?.items && !item.disabled) openSub(hot, ref.current?.querySelectorAll<HTMLElement>('[data-menu-row]')[hot] ?? null)
            else onSide?.(1)
          } else if (e.key === 'ArrowLeft') {
            if (level > 0) onClose()
            else onSide?.(-1)
          } else if (e.key === 'Enter' || e.key === ' ') {
            const item = items[hot]
            if (item?.items) openSub(hot, ref.current?.querySelectorAll<HTMLElement>('[data-menu-row]')[hot] ?? null)
            else if (item) choose(item)
          } else return
          e.preventDefault()
        }}
      >
        {items.map((item, i) =>
          item.separator ? (
            <div key={i} className="menu-sep" data-menu-row />
          ) : (
            <button
              key={i}
              type="button"
              role="menuitem"
              data-menu-row
              disabled={item.disabled}
              className={`menu-item ${hot === i ? 'hot' : ''} ${item.danger ? 'danger' : ''}`}
              onMouseEnter={(e) => {
                setHot(i)
                clearTimeout(subTimer.current)
                const el = e.currentTarget
                if (item.items && !item.disabled) subTimer.current = setTimeout(() => openSub(i, el), 120)
                else subTimer.current = setTimeout(() => setSub(null), 150)
              }}
              onClick={(e) => (item.items ? openSub(i, e.currentTarget) : choose(item))}
            >
              <span className="flex w-4 flex-none items-center justify-center text-muted">
                {item.checked ? <Check size={14} className="text-accent" /> : item.icon}
              </span>
              <span className="flex-1 truncate">{item.label}</span>
              {item.shortcut && <span className="kbd ml-6">{shortcutLabel(item.shortcut)}</span>}
              {item.items && <ChevronRight size={14} className="ml-3 text-muted" />}
            </button>
          ),
        )}
      </div>
      {sub && items[sub.index]?.items && (
        <PopupMenu
          items={items[sub.index].items!}
          x={sub.x}
          y={sub.y}
          flipX={sub.flip}
          level={level + 1}
          onClose={() => {
            setSub(null)
            onClose()
          }}
        />
      )}
    </>
  )
}
