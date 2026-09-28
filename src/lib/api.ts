/**
 * The bridge to the main process, typed. In a plain browser (the Vite dev
 * server without Electron) there is no bridge, and every call rejects.
 */

interface Bridge {
  platform: string
  call: (channel: string, ...args: unknown[]) => Promise<unknown>
  on: (channel: string, fn: (value: unknown) => void) => () => void
  setTitle: (title: string) => void
  setMenu: (menus: unknown) => void
  answerClose: (proceed: boolean) => void
  pathForFile: (file: File) => string
}

declare global {
  interface Window {
    frn?: Bridge
  }
}

export const hasBridge = typeof window !== 'undefined' && !!window.frn

export const platform: string =
  window.frn?.platform ?? (/Mac/i.test(navigator.platform) ? 'darwin' : 'win32')

export const isMac = platform === 'darwin'

export function call<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  if (!window.frn) return Promise.reject(new Error('This needs the FreedomResearchNotes desktop app.'))
  return window.frn.call(channel, ...args) as Promise<T>
}

export function on<T = unknown>(channel: string, fn: (value: T) => void): () => void {
  if (!window.frn) return () => {}
  return window.frn.on(channel, fn as (value: unknown) => void)
}

export function pathForFile(file: File): string {
  return window.frn?.pathForFile(file) ?? ''
}

/** Opens a web or e-mail link in the user's browser. */
export function openLink(url: string) {
  if (window.frn) call('shell:openExternal', url).catch(() => {})
  else window.open(url, '_blank', 'noopener')
}

/** Ctrl+S becomes ⌘S on a Mac, for display. */
export function shortcutLabel(shortcut: string | undefined): string {
  if (!shortcut) return ''
  if (!isMac) return shortcut
  return shortcut
    .replace(/Ctrl\+/g, '⌘')
    .replace(/Shift\+/g, '⇧')
    .replace(/Alt\+/g, '⌥')
    .replace(/Del$/, '⌫')
}

export const WEBSITE = 'https://freedomsoft.uk'
/** Downloads live in a public repository of their own; the source code is private. */
export const RELEASES = 'https://github.com/shahidzafarsg/freedomresearchnotes-releases'
export const DOWNLOADS = `${RELEASES}/releases/latest`
export const ISSUES = `${RELEASES}/issues`
