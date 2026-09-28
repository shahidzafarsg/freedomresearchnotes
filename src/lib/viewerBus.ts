/**
 * The document panel's viewer, reachable from menus, the ribbon, the notes and
 * the keyboard. Whichever viewer is showing registers itself here.
 */
import type { Entry } from '../types'

export type SelectionAction = 'highlight' | 'highlightNote' | 'note'

export interface ViewerApi {
  itemId: string
  /** Scrolls to a note's place and makes it flash. */
  goToEntry(entry: Entry): void
  /** The note nearest the text selected, or else the middle of what is on screen. */
  entryHere(): Entry | null
  /** Acts on the text selected in the document. Resolves to false when nothing is selected. */
  applySelection(action: SelectionAction): Promise<boolean>
  hasSelection(): boolean
  /** The page on screen, for a note that is not about any passage in particular. */
  currentPage?(): number
  /** The page number printed on a page, when it differs from its place in the PDF. */
  pageLabel?(page: number): Promise<string | undefined>
  zoomIn?(): void
  zoomOut?(): void
  setZoom?(zoom: number | 'page-width' | 'page-fit' | 'actual'): void
  goToPage?(page: number): void
  find?(query: string, again?: 'next' | 'previous'): void
  clearFind?(): void
}

let current: ViewerApi | null = null

export const viewerBus = {
  get: () => current,
  set(api: ViewerApi) {
    current = api
  },
  clear(api: ViewerApi) {
    if (current === api) current = null
  },
}
