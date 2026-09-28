import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { dismissToast, useUi } from '../../store/ui'

/** Short messages at the bottom of the window, some with an action such as Undo. */
export default function Toasts() {
  const toasts = useUi((s) => s.toasts)
  if (!toasts.length) return null
  return (
    <div className="pointer-events-none fixed bottom-9 left-1/2 z-[120] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="toast pointer-events-auto flex max-w-[640px] items-center gap-2.5 rounded-lg border border-line2 bg-panel py-2 pr-2 pl-3 text-[13px]"
        >
          {t.tone === 'error' ? (
            <TriangleAlert size={16} className="flex-none text-danger" />
          ) : t.tone === 'success' ? (
            <CheckCircle2 size={16} className="flex-none text-accent" />
          ) : (
            <Info size={16} className="flex-none text-muted" />
          )}
          <span className="selectable min-w-0 flex-1">{t.text}</span>
          {t.action && (
            <button
              type="button"
              className="btn btn-sm font-semibold text-accent"
              onClick={() => {
                t.action!.run()
                dismissToast(t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
          <button type="button" className="icon-btn h-6 w-6" aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  )
}
