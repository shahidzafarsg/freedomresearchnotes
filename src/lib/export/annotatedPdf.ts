/**
 * Export a PDF with its highlights and notes written into it as standard PDF
 * annotations, so they show in Acrobat, Edge, Chrome, Preview or any other
 * PDF reader, and travel with the file when it is shared.
 */
import { PDFDocument, PDFHexString, PDFName, PDFString, type PDFDict } from 'pdf-lib'
import type { Entry, Item, NRect } from '../../types'
import { call } from '../api'
import { COLORS } from '../colors'
import { closePdf, openPdf } from '../pdf'
import { htmlToText } from '../util'
import { locationLabel, quotedText } from '../citation'

const n = (v: number) => Math.round(v * 100) / 100

export async function buildAnnotatedPdf(item: Item, entries: Entry[], author: string): Promise<Uint8Array> {
  if (!item.file?.toLowerCase().endsWith('.pdf')) throw new Error('Only a PDF can be exported with its highlights.')
  const bytes = await call<Uint8Array>('project:readFile', item.file)
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  if (pdf.isEncrypted) throw new Error('This PDF is protected by its publisher, so highlights cannot be written into it. Export the notes to Word or a web page instead.')
  const reader = await openPdf(bytes)
  const who = PDFHexString.fromText(author.trim() || 'FreedomResearchNotes')
  try {
    for (const entry of entries) {
      const a = entry.anchor
      if (a?.type !== 'pdf') continue
      const [r, g, b] = COLORS[entry.color].rgb
      const quote = quotedText(entry)
      const text = [quote ? `“${quote}”` : '', htmlToText(entry.comment), locationLabel(entry)].filter(Boolean).join('\n\n')
      const common = {
        Type: 'Annot',
        F: 4,
        C: [r, g, b],
        T: who,
        Contents: PDFHexString.fromText(text),
        M: PDFString.fromDate(new Date(entry.modified || Date.now())),
        NM: PDFString.of(`frn-${entry.id}`),
      }

      if (!a.rects.length) {
        // A note about a page as a whole: a sticky note in its top left corner.
        const page = pdf.getPage(Math.min(a.page, pdf.getPageCount()) - 1)
        const { x, y, height } = page.getCropBox()
        const rect = [n(x + 12), n(y + height - 36), n(x + 36), n(y + height - 12)]
        const dict = pdf.context.obj({ ...common, Subtype: 'Text', Rect: rect, Name: 'Comment', Open: false })
        page.node.addAnnot(pdf.context.register(dict))
        continue
      }

      const byPage = new Map<number, NRect[]>()
      for (const rect of a.rects) byPage.set(rect.p, [...(byPage.get(rect.p) ?? []), rect])
      for (const [p, rects] of byPage) {
        if (p < 1 || p > pdf.getPageCount()) continue
        const page = pdf.getPage(p - 1)
        const view = (await reader.getPage(p)).getViewport({ scale: 1 })
        // Each rectangle in the page's own coordinates, whatever its rotation or crop.
        const boxes = rects.map((rc) => {
          const [ax, ay] = view.convertToPdfPoint(rc.x * view.width, rc.y * view.height)
          const [bx, by] = view.convertToPdfPoint((rc.x + rc.w) * view.width, (rc.y + rc.h) * view.height)
          return { left: Math.min(ax, bx), right: Math.max(ax, bx), bottom: Math.min(ay, by), top: Math.max(ay, by) }
        })
        const rect = [
          n(Math.min(...boxes.map((q) => q.left))),
          n(Math.min(...boxes.map((q) => q.bottom))),
          n(Math.max(...boxes.map((q) => q.right))),
          n(Math.max(...boxes.map((q) => q.top))),
        ]
        const quads = boxes.flatMap((q) => [q.left, q.top, q.right, q.top, q.left, q.bottom, q.right, q.bottom].map(n))

        let subtype: string
        let drawing: string
        const gs = { GS0: { Type: 'ExtGState', BM: 'Multiply', CA: 1, ca: 1 } }
        if (entry.kind === 'area') {
          subtype = 'Square'
          drawing = `${r} ${g} ${b} RG 1.5 w ${boxes.map((q) => `${n(q.left)} ${n(q.bottom)} ${n(q.right - q.left)} ${n(q.top - q.bottom)} re`).join(' ')} S`
        } else if (entry.highlight) {
          subtype = 'Highlight'
          drawing = `/GS0 gs ${r} ${g} ${b} rg ${boxes.map((q) => `${n(q.left)} ${n(q.bottom)} ${n(q.right - q.left)} ${n(q.top - q.bottom)} re`).join(' ')} f`
        } else {
          // In the notes but not highlighted: underlined, so its place can still be seen.
          subtype = 'Underline'
          drawing = `${r * 0.7} ${g * 0.7} ${b * 0.7} RG 1 w ${boxes.map((q) => `${n(q.left)} ${n(q.bottom + 1)} m ${n(q.right)} ${n(q.bottom + 1)} l`).join(' ')} S`
        }
        const appearance = pdf.context.register(
          pdf.context.stream(drawing, { Type: 'XObject', Subtype: 'Form', BBox: rect, Resources: { ExtGState: gs } }),
        )
        const dict: PDFDict = pdf.context.obj({
          ...common,
          Subtype: subtype,
          Rect: rect,
          ...(subtype === 'Square' ? { BS: { W: 1.5 } } : { QuadPoints: quads }),
        })
        dict.set(PDFName.of('AP'), pdf.context.obj({ N: appearance }))
        page.node.addAnnot(pdf.context.register(dict))
      }
    }
  } finally {
    closePdf(reader)
  }
  return pdf.save()
}
