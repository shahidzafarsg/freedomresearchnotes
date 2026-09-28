/**
 * Export to a web page: "Notes.html" with a "Notes_files" folder beside it
 * holding its stylesheet, a small script for filtering the notes, the picture
 * of each passage's place, and (when asked) copies of the source documents.
 * It is laid out for reading on screen, in light or dark, and for printing.
 */
import type { Entry, Item } from '../../types'
import { COLORS, COLOR_NAMES, colorLabel } from '../colors'
import { KIND_LABELS, apaReference, authorsToText, displayTitle, captionPage, inTextCitation, locationLabel, quotedText, referenceSortKey, sectionOf } from '../citation'
import { escapeHtml as esc, formatDate } from '../util'
import { type ExportData, type ExportOptions, countNotes, fileLabel } from './gather'
import { documentCopy, imagePath, resourcesFolderFor } from './markdown'

export interface WebPageResult {
  html: string
  /** Files for the resources folder: written from data, or copied from the project. */
  files: { rel: string; data?: string; fromProject?: string }[]
}

const ALLOWED = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'CODE', 'PRE', 'MARK', 'SUB', 'SUP', 'A', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4'])

/** A note's HTML with nothing but plain formatting and web links left in it. */
function cleanHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return esc(node.textContent ?? '')
    if (!(node instanceof HTMLElement)) return ''
    const inner = Array.from(node.childNodes).map(walk).join('')
    if (!ALLOWED.has(node.tagName)) return inner
    const tag = node.tagName.toLowerCase().replace(/^h[1-4]$/, 'h4')
    if (tag === 'br') return '<br>'
    if (tag === 'a') {
      const href = node.getAttribute('href') ?? ''
      return /^(https?|mailto):/i.test(href) ? `<a href="${esc(href)}" rel="noopener">${inner}</a>` : inner
    }
    return `<${tag}>${inner}</${tag}>`
  }
  return Array.from(doc.body.childNodes).map(walk).join('')
}

function reference(item: Item): string {
  return apaReference(item)
    .map((r) => (r.italic ? `<i>${esc(r.text)}</i>` : esc(r.text)))
    .join('')
    .replace(/(https?:\/\/[^\s<]+)/g, (url) => `<a href="${url}" rel="noopener">${url}</a>`)
}

function details(item: Item, documentLink: string | null): string {
  const m = item.meta ?? {}
  const rows: [string, string][] = [
    ['Document', documentLink ? `<a href="${esc(encodeURI(documentLink))}">${esc(fileLabel(item))}</a>` : esc(fileLabel(item))],
  ]
  if (m.title) rows.push(['Title', esc(m.title)])
  const authors = authorsToText(m.authors).split('\n').filter(Boolean).join('; ')
  if (authors) rows.push(['Authors', esc(authors)])
  if (m.year) rows.push(['Year', esc(m.year)])
  if (m.kind) rows.push(['Type', KIND_LABELS[m.kind]])
  if (m.publication) rows.push(['Published in', esc([m.publication, m.volume && `vol. ${m.volume}`, m.issue && `no. ${m.issue}`, m.pages && `pp. ${m.pages}`].filter(Boolean).join(', '))])
  if (m.publisher) rows.push(['Publisher', esc(m.publisher)])
  if (m.doi) rows.push(['DOI', `<a href="https://doi.org/${esc(m.doi)}" rel="noopener">${esc(m.doi)}</a>`])
  if (m.url) rows.push(['Web address', `<a href="${esc(m.url)}" rel="noopener">${esc(m.url)}</a>`])
  if (m.accessed) rows.push([item.file ? 'Captured' : 'Accessed', esc(formatDate(m.accessed, true))])
  rows.push(['Reference', reference(item)])
  return `<table class="details">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`
}

function entryHtml(item: Item, entry: Entry, options: ExportOptions, folder: string, files: WebPageResult['files'], figure: { n: number }, labels: ExportData['colorLabels']): string {
  const where = [locationLabel(entry, true), sectionOf(entry) && `Section: ${sectionOf(entry)}`].filter(Boolean).join(' · ')
  const kind = entry.kind === 'area' ? 'Snapshot' : entry.kind === 'note' ? 'Note' : entry.listed ? 'Passage' : 'Highlight'
  const label = labels[entry.color] ? `<span class="label">${esc(colorLabel(entry.color, labels))}</span>` : ''
  const parts: string[] = [`<div class="where"><span class="kind">${kind}</span>${where ? ` <span>${esc(where)}</span>` : ''}${label}</div>`]
  const quote = quotedText(entry)
  if (quote) parts.push(`<blockquote>“${esc(quote)}”</blockquote>`)
  if (quote || entry.anchor) parts.push(`<p class="cite">${esc(inTextCitation(item, entry))}</p>`)
  if (options.screenshots && entry.screenshot) {
    const rel = imagePath(folder, entry.screenshot)
    files.push({ rel, fromProject: entry.screenshot })
    figure.n++
    const page = captionPage(entry)
    parts.push(
      `<figure><img src="${esc(encodeURI(rel))}" alt="The place of this ${kind.toLowerCase()} in ${esc(fileLabel(item))}${page}" loading="lazy"><figcaption><b>Figure ${figure.n}.</b> Where this appears in ${esc(fileLabel(item))}${page}.</figcaption></figure>`,
    )
  }
  if (options.comments && entry.comment) {
    const comment = cleanHtml(entry.comment)
    if (comment.replace(/<[^>]+>/g, '').trim()) parts.push(`<div class="comment"><h4>My notes</h4>${comment}</div>`)
  }
  if (options.tags && entry.tags.length) parts.push(`<p class="tags">${entry.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</p>`)
  const text = [entry.quote ?? '', entry.comment.replace(/<[^>]+>/g, ' '), entry.tags.join(' '), where].join(' ').toLowerCase()
  return `<article class="note c-${entry.color}" data-color="${entry.color}" data-text="${esc(text.replace(/\s+/g, ' ').slice(0, 4000))}">${parts.join('\n')}</article>`
}

export function buildWebPage(data: ExportData, options: ExportOptions, fileName: string): WebPageResult {
  const folder = resourcesFolderFor(fileName)
  const files: WebPageResult['files'] = [
    { rel: `${folder}/notes.css`, data: STYLES },
    { rel: `${folder}/notes.js`, data: SCRIPT },
  ]
  const figure = { n: 0 }
  const exported = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const notes = countNotes(data)
  const used = COLOR_NAMES.filter((c) => data.sources.some((s) => s.entries.some((e) => e.color === c)))

  const sections = data.sources.map((src, i) => {
    const id = `s${i + 1}`
    const head: string[] = []
    if (src.path.length) head.push(`<p class="path">${esc(src.path.join(' › '))}</p>`)
    head.push(`<h2>${esc(displayTitle(src.item))}</h2>`)
    if (src.item.type !== 'note' || src.item.meta?.title) {
      const doc = options.documents ? documentCopy(folder, src.item) : null
      if (doc) files.push(doc.copy)
      head.push(details(src.item, doc?.link ?? null))
    }
    const body: string[] = []
    if (src.page) body.push(`<div class="page">${cleanHtml(src.page)}</div>`)
    if (!src.entries.length && !src.page) body.push('<p class="empty">No notes yet.</p>')
    for (const entry of src.entries) body.push(entryHtml(src.item, entry, options, folder, files, figure, data.colorLabels))
    return `<section class="source" id="${id}">\n${head.join('\n')}\n${body.join('\n')}\n</section>`
  })

  const toc =
    data.sources.length > 1
      ? `<nav class="toc" aria-label="Contents"><h2>Contents</h2><ol>${data.sources
          .map((s, i) => `<li><a href="#s${i + 1}">${esc(displayTitle(s.item))}</a><span>${s.entries.length}</span></li>`)
          .join('')}</ol></nav>`
      : ''

  let references = ''
  if (options.references) {
    const items = data.sources.filter((s) => s.item.type !== 'note' || s.item.meta?.title).map((s) => s.item)
    if (items.length) {
      references = `<section class="references"><h2>References</h2>${[...items]
        .sort((a, b) => referenceSortKey(a).localeCompare(referenceSortKey(b)))
        .map((item) => `<p>${reference(item)}</p>`)
        .join('\n')}</section>`
    }
  }

  const chips = used
    .map((c) => `<button type="button" class="chip c-${c}" data-color="${c}" title="${esc(colorLabel(c, data.colorLabels))}" aria-pressed="false"><i></i>${esc(data.colorLabels[c] || COLORS[c].label)}</button>`)
    .join('')

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="FreedomResearchNotes">
<title>${esc(data.title)}: research notes</title>
<link rel="stylesheet" href="${esc(encodeURI(folder))}/notes.css">
</head>
<body>
<header class="head">
<h1>${esc(data.title)}</h1>
<p class="sub">Research notes from ${esc(data.scopeLabel)}, exported from FreedomResearchNotes on ${exported}. ${data.sources.length} source${data.sources.length === 1 ? '' : 's'}, ${notes} note${notes === 1 ? '' : 's'}.</p>
<div class="tools" hidden><input type="search" id="filter" placeholder="Filter the notes" aria-label="Filter the notes">${chips}<span id="shown"></span></div>
</header>
${toc}
<main>
${sections.join('\n')}
${references}
</main>
<footer>Exported from FreedomResearchNotes, free software from <a href="https://freedomsoft.uk" rel="noopener">freedomsoft.uk</a>.</footer>
<script src="${esc(encodeURI(folder))}/notes.js"></script>
</body>
</html>
`
  return { html, files }
}

const COLOR_CSS = COLOR_NAMES.map(
  (c) => `.c-${c}{--mark:${COLORS[c].line};--soft:${COLORS[c].soft}}`,
).join('\n')

const STYLES = `/* FreedomResearchNotes export */
:root{--bg:#f6f7f8;--paper:#fff;--fg:#1f2937;--muted:#6b7280;--line:#e5e7eb;--accent:#0f766e;--quote:#1f2937;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#0f1316;--paper:#161b20;--fg:#e5e7eb;--muted:#9ca3af;--line:#2a3139;--accent:#2dd4bf;--quote:#e5e7eb}}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0 auto;max-width:880px;padding:40px 24px 64px;font:15px/1.6 "Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif;color:var(--fg)}
a{color:var(--accent)}
h1{font-size:30px;line-height:1.2;margin:0 0 6px;letter-spacing:-.01em}
h2{font-size:21px;line-height:1.3;margin:0 0 14px}
.sub{color:var(--muted);margin:0 0 18px}
.tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 24px}
.tools input{flex:1 1 220px;min-width:0;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--fg);font:inherit}
.chip{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border:1px solid var(--line);border-radius:999px;background:var(--paper);color:var(--fg);font:inherit;font-size:13px;cursor:pointer}
.chip i{width:10px;height:10px;border-radius:50%;background:var(--mark)}
.chip[aria-pressed=true]{border-color:var(--mark);box-shadow:inset 0 0 0 1px var(--mark)}
#shown{color:var(--muted);font-size:13px}
.toc{background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:18px 22px;margin:0 0 28px}
.toc h2{font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:8px}
.toc ol{margin:0;padding-left:20px}
.toc li{padding:2px 0}
.toc li span{float:right;color:var(--muted);font-size:13px}
.source{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:26px 28px;margin:0 0 26px}
.path{margin:0 0 4px;color:var(--accent);font-size:13px;font-weight:600}
.details{width:100%;border-collapse:collapse;margin:0 0 18px;font-size:13.5px}
.details th,.details td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}
.details th{width:22%;background:color-mix(in srgb,var(--line) 45%,transparent);font-weight:600}
.details td{overflow-wrap:anywhere}
.note{border-top:1px solid var(--line);padding:18px 0 6px}
.where{font-size:13px;font-weight:600;color:var(--fg);margin:0 0 8px;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.kind{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--mark)}
.label{color:var(--muted);font-weight:400}
blockquote{margin:0 0 6px;padding:10px 16px;border-left:5px solid var(--mark);background:var(--soft);border-radius:0 8px 8px 0;font:italic 16px/1.6 Georgia,"Times New Roman",serif;color:#1f2937}
.cite{margin:0 0 10px;text-align:right;color:var(--muted);font-size:13px}
figure{margin:10px 0 12px}
figure img{display:block;max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px;background:#fff}
figcaption{color:var(--muted);font-size:12.5px;margin-top:6px}
.comment h4{margin:0 0 4px;font-size:13px;color:var(--accent)}
.comment p{margin:0 0 8px}
.page{margin:0 0 12px}
.tags{margin:6px 0 8px;display:flex;flex-wrap:wrap;gap:6px}
.tags span{font-size:12px;padding:1px 8px;border-radius:999px;background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent)}
.empty{color:var(--muted);font-style:italic}
.references{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:26px 28px}
.references p{padding-left:36px;text-indent:-36px;margin:0 0 10px;overflow-wrap:anywhere}
footer{margin-top:30px;color:var(--muted);font-size:13px;text-align:center}
.hidden{display:none!important}
${COLOR_CSS}
@media print{
  html,body{background:#fff;color:#000}
  body{max-width:none;padding:0;font-size:11pt}
  .tools,.toc li span{display:none!important}
  .source,.references,.toc{border:0;padding:0;border-radius:0}
  .source{break-before:page}
  .note{break-inside:avoid}
  a{color:inherit}
}
`

const SCRIPT = `// Filters the notes by words and by highlight colour.
(function () {
  var tools = document.querySelector('.tools')
  if (!tools) return
  tools.hidden = false
  var input = document.getElementById('filter')
  var shown = document.getElementById('shown')
  var chips = Array.prototype.slice.call(document.querySelectorAll('.chip'))
  var notes = Array.prototype.slice.call(document.querySelectorAll('.note'))
  var sources = Array.prototype.slice.call(document.querySelectorAll('.source'))
  var colours = {}
  function update() {
    var words = input.value.toLowerCase().split(/\\s+/).filter(Boolean)
    var anyColour = Object.keys(colours).some(function (c) { return colours[c] })
    var count = 0
    notes.forEach(function (n) {
      var text = n.getAttribute('data-text') || ''
      var ok = words.every(function (w) { return text.indexOf(w) >= 0 }) && (!anyColour || colours[n.getAttribute('data-color')])
      n.classList.toggle('hidden', !ok)
      if (ok) count++
    })
    var filtering = words.length > 0 || anyColour
    sources.forEach(function (s) {
      s.classList.toggle('hidden', filtering && !s.querySelector('.note:not(.hidden)'))
    })
    shown.textContent = filtering ? count + ' of ' + notes.length + ' notes' : ''
  }
  input.addEventListener('input', update)
  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      var c = chip.getAttribute('data-color')
      colours[c] = !colours[c]
      chip.setAttribute('aria-pressed', colours[c] ? 'true' : 'false')
      update()
    })
  })
})()
`
