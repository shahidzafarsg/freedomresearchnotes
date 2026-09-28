import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface Props {
  title?: ReactNode
  icon?: ReactNode
  width?: number
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Enter submits the dialog (unless typing in a multi-line field). */
  onSubmit?: () => void
  closeOnBackdrop?: boolean
}

/** A dialog over the window: Esc closes it, Enter submits it, focus starts inside it. */
export default function Modal({ title, icon, width = 520, onClose, children, footer, onSubmit, closeOnBackdrop = true }: Props) {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = box.current
    const first = el?.querySelector<HTMLElement>('[data-autofocus], input:not([type=checkbox]):not([type=radio]), textarea, select')
    ;(first ?? el)?.focus()
  }, [])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className="modal outline-none"
        style={{ width: `min(${width}px, calc(100vw - 40px))` }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            onClose()
          } else if (e.key === 'Enter' && onSubmit && !(e.target instanceof HTMLTextAreaElement) && !(e.target as HTMLElement).isContentEditable && !(e.target instanceof HTMLButtonElement)) {
            e.preventDefault()
            onSubmit()
          }
        }}
      >
        {title !== undefined && (
          <div className="flex items-center gap-2.5 px-5 pt-4 pb-2">
            {icon && <span className="text-accent">{icon}</span>}
            <h2 className="flex-1 text-[15.5px] font-semibold">{title}</h2>
            <button type="button" className="icon-btn -mr-2" aria-label="Close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        )}
        <div className="thin-scroll min-h-0 flex-1 overflow-auto px-5 py-2">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}
