import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import App from './App'
import ErrorBoundary from './components/ui/ErrorBoundary'
import * as actions from './store/actions'
import * as exporter from './lib/export'
import * as store from './store/project'
import * as ui from './store/ui'
import { viewerBus } from './lib/viewerBus'
import { runCommand } from './commands'

declare global {
  interface Window {
    /** For scripts/smoke.mjs and scripts/make-sample.mjs, which drive the app through the debugger. */
    __frn?: unknown
  }
}
window.__frn = { actions, exporter, store, ui, viewerBus, runCommand }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
