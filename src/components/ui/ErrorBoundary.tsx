import { Component, type ReactNode } from 'react'

interface State {
  error: Error | null
}

/**
 * If the interface itself fails, say so plainly and offer a reload. The
 * project's files are written as the user works, so nothing saved is lost.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex h-full items-center justify-center bg-bg p-8">
        <div className="max-w-lg rounded-xl border border-line bg-panel p-6 shadow-lg">
          <h1 className="mb-2 text-[17px] font-semibold">Something went wrong</h1>
          <p className="mb-3 text-fg2">
            FreedomResearchNotes met an unexpected problem. Your notes are saved as you work, so reloading the window is safe.
          </p>
          <pre className="selectable mb-4 max-h-40 overflow-auto rounded bg-panel2 p-2 text-[11.5px] text-muted">{String(this.state.error.stack ?? this.state.error.message)}</pre>
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
            Reload the window
          </button>
        </div>
      </div>
    )
  }
}
