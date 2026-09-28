/**
 * Runs an export: asks where to save it, draws any missing pictures, builds
 * the file in the chosen format and writes it (with its resources folder, for
 * a web page or Markdown).
 */
import { call, platform } from '../api'
import { getProject, itemById } from '../../store/project'
import { ui } from '../../store/ui'
import { buildAnnotatedPdf } from './annotatedPdf'
import { buildBibtex } from './bibtex'
import { buildDocx } from './docx'
import { type ExportFormat, type ExportOptions, type ExportScope, ensureScreenshots, gather } from './gather'
import { buildMarkdown } from './markdown'
import { buildWebPage } from './webpage'

export * from './gather'

export const FORMATS: Record<ExportFormat, { label: string; ext: string; filter: string; hint: string }> = {
  docx: { label: 'Word document', ext: 'docx', filter: 'Word document', hint: 'One .docx file, with the pictures inside it. Opens in Word, LibreOffice and Google Docs.' },
  html: { label: 'Web page', ext: 'html', filter: 'Web page', hint: 'An .html page with a folder beside it for its pictures and style. Opens in any browser, and prints well.' },
  markdown: { label: 'Markdown', ext: 'md', filter: 'Markdown', hint: 'A .md file with a folder beside it for its pictures. For Obsidian, GitHub and other Markdown editors.' },
  bibtex: { label: 'BibTeX', ext: 'bib', filter: 'BibTeX', hint: 'A .bib file for LaTeX, Zotero or JabRef: one entry per source, with its notes in the annote field.' },
  pdf: { label: 'PDF with highlights', ext: 'pdf', filter: 'PDF document', hint: 'A copy of this PDF with your highlights and notes written into it, for any PDF reader.' },
}

const sep = platform === 'win32' ? '\\' : '/'

function safeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '') || 'Notes'
}

function defaultName(scope: ExportScope, format: ExportFormat): string {
  const m = getProject().manifest
  if (scope.kind === 'item') {
    const item = itemById(scope.id)
    return format === 'pdf' ? `${item?.name ?? 'Document'} (with highlights)` : `${item?.name ?? 'Notes'} - Notes`
  }
  if (scope.kind === 'folder') return `${itemById(scope.id)?.name ?? 'Folder'} - Notes`
  return format === 'bibtex' ? `${m?.name ?? 'Project'} - References` : `${m?.name ?? 'Project'} - Research Notes`
}

const baseName = (file: string) => file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1)

/** Resolves to the path written, or null when the user cancels. */
export async function runExport(scope: ExportScope, format: ExportFormat, options: ExportOptions, progress: (text: string) => void): Promise<string | null> {
  const { root } = getProject()
  if (!root) throw new Error('Open a project first.')
  const data = gather(scope, options)
  if (format === 'pdf') {
    if (scope.kind !== 'item') throw new Error('Choose one PDF to export with its highlights.')
  } else if (!data.sources.length) {
    throw new Error('There is nothing to export here yet.')
  }
  const info = FORMATS[format]
  const file = await call<string | null>('dialog:pickSave', {
    title: `Export as ${info.label}`,
    defaultPath: `${root}${sep}exports${sep}${safeFileName(defaultName(scope, format))}.${info.ext}`,
    filters: [{ name: info.filter, extensions: [info.ext] }],
  })
  if (!file) return null
  const encoder = new TextEncoder()

  switch (format) {
    case 'docx': {
      if (options.screenshots) await ensureScreenshots(data, progress)
      progress('Writing the Word document…')
      await call('export:write', { file, data: await buildDocx(data, options, progress) })
      break
    }
    case 'markdown': {
      if (options.screenshots) await ensureScreenshots(data, progress)
      progress('Writing the Markdown file…')
      const r = buildMarkdown(data, options, baseName(file))
      await call('export:write', { file, data: encoder.encode(r.text), extras: r.images.map((i) => ({ rel: i.rel, fromProject: i.fromProject })) })
      break
    }
    case 'html': {
      if (options.screenshots) await ensureScreenshots(data, progress)
      progress('Writing the web page…')
      const r = buildWebPage(data, options, baseName(file))
      await call('export:write', {
        file,
        data: encoder.encode(r.html),
        extras: r.files.map((f) => (f.fromProject ? { rel: f.rel, fromProject: f.fromProject } : { rel: f.rel, data: encoder.encode(f.data ?? '') })),
      })
      break
    }
    case 'bibtex': {
      progress('Writing the BibTeX file…')
      await call('export:write', { file, data: encoder.encode(buildBibtex(data, options)) })
      break
    }
    case 'pdf': {
      const item = itemById(scope.kind === 'item' ? scope.id : null)
      if (!item) throw new Error('That document is no longer in the project.')
      progress('Writing the highlights into the PDF…')
      const entries = (getProject().notes[item.id]?.entries ?? []).filter((e) => e.highlight || e.listed)
      await call('export:write', { file, data: await buildAnnotatedPdf(item, entries, ui().settings?.authorName ?? '') })
      break
    }
  }
  return file
}
