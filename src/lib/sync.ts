/**
 * Moving between the document and the notes, the way Overleaf moves between
 * source and PDF: → shows the notes for a place in the document, ← shows the
 * place in the document a note came from. Double-clicking does the same.
 */
import { viewerBus } from './viewerBus'
import { findEntry } from '../store/project'
import { requestFocus, requestNavigate, toast, ui } from '../store/ui'

/** → The note for the text selected in the document, or for the place on screen. */
export function goToNotesHere() {
  const viewer = viewerBus.get()
  if (!viewer) {
    toast('Open a document first.')
    return
  }
  const entry = viewer.entryHere()
  if (entry) requestFocus(entry)
  else toast('There are no notes near this place in the document.')
}

/** ← The place in the document of the note last picked in the Notes panel. */
export function goToPlaceOfActive() {
  const id = ui().activeEntryId
  const found = id ? findEntry(id) : null
  if (!found) {
    toast('Pick a note in the Notes panel first.')
    return
  }
  if (!found.entry.anchor) {
    toast('This note is not attached to a place in the document.')
    return
  }
  requestNavigate(found.item.id, found.entry.id)
}
