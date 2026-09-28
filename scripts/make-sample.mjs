/**
 * Makes the sample project that the start screen and Help, Open the Sample
 * Project offer: a short paper, clearly marked as fictional, imported into a
 * new project by the app itself, with highlights, notes, a snapshot of its
 * figure and a note page, each made through the app's own commands so that
 * pages, paragraphs, sections and pictures are exactly what the app records.
 * The finished project is copied to resources/sample/, which the installers
 * include.
 *
 *   npm run build && npm run sample
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { SELECT_PHRASE, connect, sleep } from './cdp.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'frn-sample-'))
const PROJECT = 'Sample Project'
const PORT = 9345

// -- the paper ------------------------------------------------------------------------

const TITLE = 'Retrieval Practice and Long-Term Retention in Introductory Statistics'
const ABSTRACT =
  'Students often reread their notes to prepare for examinations, although testing oneself is known to produce more durable learning. This sample study compared three ways of revising for an introductory statistics course: rereading, massed retrieval practice and spaced retrieval practice. One hundred and twenty undergraduates took part over six weeks. On a final test given one month after the last session, students who practised retrieval at spaced intervals recalled 64% of the key ideas, against 47% after massed retrieval and 38% after rereading. The advantage held for both definitions and worked problems. We discuss why spacing and retrieval work together, and what this means for the design of revision schedules.'

/** The body of the paper: headings, paragraphs and the figure, in order. */
const BODY = [
  ['h1', '1. Introduction'],
  [
    'p',
    'Few findings in the psychology of learning are as robust as the testing effect: information that is retrieved from memory is remembered better than information that is only studied again. Yet surveys of students repeatedly find that rereading and highlighting remain the most popular ways to revise, perhaps because they feel fluent and require little effort.',
  ],
  [
    'p',
    'A second robust finding is the spacing effect. Study sessions that are spread out over time lead to better retention than the same amount of study crowded into a single session. Spacing is thought to help because each session requires the learner to reconstruct what was partly forgotten, which strengthens the memory more than easy repetition does.',
  ],
  [
    'p',
    'Although both effects are well known, fewer studies have combined them in a real course over several weeks. The present study asked whether spaced retrieval practice improves long-term retention in an introductory statistics course more than massed retrieval practice or rereading, and whether any benefit extends from definitions to worked problems.',
  ],
  ['h1', '2. Method'],
  ['h2', '2.1 Participants'],
  [
    'p',
    'One hundred and twenty first-year undergraduates (78 women and 42 men; mean age 19.4 years) enrolled in an introductory statistics course took part in exchange for course credit. They were randomly assigned to one of three revision conditions of forty students each.',
  ],
  ['h2', '2.2 Materials and procedure'],
  [
    'p',
    'Each week, students read a short text on one topic of the course, such as sampling distributions or confidence intervals. They then revised it in one of three ways. In the rereading condition, they read the text again. In the massed retrieval condition, they answered twelve short questions on the text in a single session on the same day. In the spaced retrieval condition, they answered the same twelve questions divided across three sessions held one, three and seven days after the reading.',
  ],
  [
    'p',
    'All students spent the same total time revising. One month after the sixth and final week, they took an unannounced test with forty questions: twenty on definitions, and twenty worked problems that required applying a concept to new data.',
  ],
  ['h2', '2.3 Analysis'],
  [
    'p',
    'Answers on the final test were scored by two raters who did not know which condition each student had been in. The raters agreed on 96% of answers, and the remaining disagreements were settled by discussion. The proportion of key ideas recalled was compared across the three conditions with a one-way analysis of variance.',
  ],
  ['h1', '3. Results'],
  [
    'p',
    'Figure 1 shows the proportion of key ideas recalled on the final test in each condition. Spaced retrieval practice produced the best retention (M = 64%, SD = 11), followed by massed retrieval practice (M = 47%, SD = 13) and rereading (M = 38%, SD = 12). A one-way analysis of variance confirmed that the conditions differed, F(2, 117) = 48.6, p < .001.',
  ],
  ['figure'],
  [
    'p',
    'The advantage of spaced retrieval held for both kinds of question. On definitions it was 19 percentage points over rereading, and on worked problems it was 32 points, which suggests that retrieving a concept on several occasions also helps students to apply it in new situations.',
  ],
  ['h1', '4. Discussion'],
  [
    'p',
    'Retrieval practice and spacing appear to work together rather than separately. Each spaced session obliged students to recall material that had begun to fade, and this effortful retrieval seems to have made the knowledge both more durable and more flexible.',
  ],
  [
    'p',
    'The results carry a practical message for students and teachers: revision schedules should replace some rereading with short, spaced quizzes. Because the benefit was largest for worked problems, such quizzes may be especially useful in subjects where students must apply ideas rather than repeat them.',
  ],
  [
    'p',
    'The study has limitations. It took place in a single course at one institution, and the final test was given only one month after the last session. Future studies should follow students over a longer period and in other subjects.',
  ],
  ['h1', 'References'],
  ['ref', 'Example, D. (2023). Why rereading feels effective. Sample Review of Learning, 4(1), 1–9.'],
  ['ref', 'Sample, C. (2024). Spacing in the classroom: A practical guide. Example Press.'],
]

async function makePaper(file) {
  const W = 595.28
  const H = 841.89
  const LEFT = 78
  const RIGHT = W - 78
  const TOP = H - 76
  const BOTTOM = 80
  const FIRST_PAGE = 45

  const pdf = await PDFDocument.create()
  pdf.setTitle(TITLE)
  pdf.setAuthor('Clara Sample; David Example')
  pdf.setSubject('A fictional paper, written to show how FreedomResearchNotes works')
  pdf.setKeywords(['retrieval practice', 'spacing effect', 'long-term retention', 'statistics education'])
  pdf.setCreator('FreedomResearchNotes')
  pdf.setProducer('FreedomResearchNotes')
  pdf.setCreationDate(new Date('2025-06-02T09:00:00Z'))
  pdf.setModificationDate(new Date('2025-06-02T09:00:00Z'))

  const serif = await pdf.embedFont(StandardFonts.TimesRoman)
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold)
  const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic)
  const sans = await pdf.embedFont(StandardFonts.Helvetica)
  const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const INK = rgb(0.1, 0.1, 0.12)
  const GREY = rgb(0.4, 0.4, 0.44)
  const TEAL = rgb(0.05, 0.58, 0.53)

  let page = null
  let y = 0
  let n = 0
  let figure = null

  const newPage = () => {
    page = pdf.addPage([W, H])
    n++
    if (n === 1) page.drawText('Journal of Sample Studies, 12(3), 45–47 (2025)', { x: LEFT, y: H - 42, size: 8.5, font: italic, color: GREY })
    else {
      page.drawText('SAMPLE AND EXAMPLE', { x: LEFT, y: H - 42, size: 8, font: sans, color: GREY })
      const t = 'RETRIEVAL PRACTICE AND RETENTION'
      page.drawText(t, { x: RIGHT - sans.widthOfTextAtSize(t, 8), y: H - 42, size: 8, font: sans, color: GREY })
    }
    // The page number printed at the foot, as a journal's run 45, 46, 47.
    const label = String(FIRST_PAGE + n - 1)
    page.drawText(label, { x: W / 2 - serif.widthOfTextAtSize(label, 9) / 2, y: 40, size: 9, font: serif, color: GREY })
    y = TOP
  }

  const wrap = (text, font, size, width) => {
    const out = []
    let line = ''
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (!line || font.widthOfTextAtSize(next, size) <= width) line = next
      else {
        out.push(line)
        line = word
      }
    }
    if (line) out.push(line)
    return out
  }

  /** Text in lines, with space after it; `center` centres each line. */
  const block = (text, { font = serif, size = 11, lead = 15.2, before = 0, after = 7.5, indent = 0, right = 0, center = false, color = INK } = {}) => {
    y -= before
    for (const line of wrap(text, font, size, RIGHT - LEFT - indent - right)) {
      if (y - lead < BOTTOM) newPage()
      const x = center ? (W - font.widthOfTextAtSize(line, size)) / 2 : LEFT + indent
      page.drawText(line, { x, y: y - size, size, font, color })
      y -= lead
    }
    y -= after
  }

  const drawFigure = () => {
    const w = 320
    const h = 176
    if (y - h - 40 < BOTTOM) newPage()
    const x0 = (W - w) / 2
    const top = y - 4
    const bottom = top - h
    const axisX = x0 + 44
    const axisY = bottom + 26
    const plotH = h - 44
    page.drawRectangle({ x: x0, y: bottom, width: w, height: h, borderColor: rgb(0.82, 0.84, 0.86), borderWidth: 0.6 })
    for (const v of [0, 25, 50, 75]) {
      const gy = axisY + (v / 80) * plotH
      page.drawLine({ start: { x: axisX, y: gy }, end: { x: x0 + w - 14, y: gy }, thickness: 0.4, color: rgb(0.86, 0.88, 0.9) })
      const t = `${v}%`
      page.drawText(t, { x: axisX - 6 - sans.widthOfTextAtSize(t, 7.5), y: gy - 2.5, size: 7.5, font: sans, color: GREY })
    }
    page.drawLine({ start: { x: axisX, y: axisY }, end: { x: x0 + w - 14, y: axisY }, thickness: 0.8, color: GREY })
    const bars = [
      ['Rereading', 38],
      ['Massed retrieval', 47],
      ['Spaced retrieval', 64],
    ]
    const slot = (x0 + w - 14 - axisX) / bars.length
    bars.forEach(([name, value], i) => {
      const bh = (value / 80) * plotH
      const bx = axisX + slot * i + slot * 0.22
      const bw = slot * 0.56
      page.drawRectangle({ x: bx, y: axisY, width: bw, height: bh, color: i === 2 ? TEAL : rgb(0.6, 0.66, 0.7) })
      const v = `${value}%`
      page.drawText(v, { x: bx + bw / 2 - sansBold.widthOfTextAtSize(v, 8) / 2, y: axisY + bh + 4, size: 8, font: sansBold, color: INK })
      page.drawText(name, { x: bx + bw / 2 - sans.widthOfTextAtSize(name, 7.5) / 2, y: axisY - 12, size: 7.5, font: sans, color: INK })
    })
    figure = { page: n, x: x0 / W, y: (H - top) / H, w: w / W, h: h / H }
    y = bottom - 8
    block('Figure 1. Proportion of key ideas recalled one month later, by revision condition.', { font: italic, size: 9.5, lead: 12.5, after: 12, center: true })
  }

  newPage()
  block(TITLE, { font: bold, size: 19, lead: 24, before: 8, after: 10, center: true })
  block('Clara Sample and David Example', { size: 12, lead: 16, after: 2, center: true })
  block('Department of Education, Example University; School of Psychology, Sample College', { font: italic, size: 9.5, lead: 13, after: 8, center: true })
  block('This is a fictional paper, written to show how FreedomResearchNotes works. Its authors, study and data are invented.', {
    font: italic,
    size: 8.5,
    lead: 11,
    after: 16,
    center: true,
    color: TEAL,
  })
  block('Abstract', { font: bold, size: 11, lead: 15, after: 6, indent: 30 })
  block(ABSTRACT, { size: 10, lead: 13.6, after: 8, indent: 30, right: 30 })
  block('Keywords: retrieval practice; spacing effect; long-term retention; statistics education', { font: italic, size: 10, lead: 13.6, after: 20, indent: 30, right: 30 })

  for (const [kind, text] of BODY) {
    if (kind === 'h1') block(text, { font: bold, size: 13, lead: 17, before: 8, after: 7 })
    else if (kind === 'h2') block(text, { font: italic, size: 11, lead: 15.2, before: 2, after: 8 })
    else if (kind === 'p') block(text)
    else if (kind === 'figure') drawFigure()
    else if (kind === 'ref') block(text, { size: 9.5, lead: 12.8, after: 5, indent: 0 })
  }

  fs.writeFileSync(file, await pdf.save())
  return { pages: n, figure }
}

// -- the notes ---------------------------------------------------------------------------

const COLOUR_MEANINGS = {
  yellow: 'Key finding',
  green: 'Method',
  blue: 'Definition',
  pink: 'Question or critique',
  purple: 'Idea for my work',
  orange: 'To check',
}

/** Each passage: the words, what to do with them, and the note written about them. */
const PASSAGES = [
  {
    text: 'information that is retrieved from memory is remembered better than information that is only studied again',
    action: 'highlightNote',
    color: 'yellow',
    comment: '<p>The testing effect in one sentence. A good opening for the literature review.</p>',
    tags: ['testing effect'],
  },
  {
    text: 'rereading and highlighting remain the most popular ways to revise',
    action: 'highlightNote',
    color: 'orange',
    comment: '<p>Is this still true for online courses? Look for a recent survey.</p>',
    tags: ['students'],
  },
  { text: 'perhaps because they feel fluent and require little effort', action: 'highlight', color: 'yellow' },
  {
    text: 'Study sessions that are spread out over time lead to better retention than the same amount of study crowded into a single session.',
    action: 'highlightNote',
    color: 'blue',
    comment: '<p>Definition of the <strong>spacing effect</strong>.</p>',
    tags: ['spacing effect', 'definition'],
  },
  {
    text: 'In the spaced retrieval condition, they answered the same twelve questions divided across three sessions held one, three and seven days after the reading.',
    action: 'highlightNote',
    color: 'green',
    comment: '<p>The spacing schedule: 1, 3 and 7 days after the reading. Could the same schedule work in my study?</p>',
    tags: ['method'],
  },
  {
    text: 'Spaced retrieval practice produced the best retention (M = 64%, SD = 11), followed by massed retrieval practice (M = 47%, SD = 13) and rereading (M = 38%, SD = 12).',
    action: 'highlightNote',
    color: 'yellow',
    comment: '<p>The main result: 26 points better than rereading, one month later.</p>',
    tags: ['results'],
  },
  {
    text: 'revision schedules should replace some rereading with short, spaced quizzes',
    action: 'highlightNote',
    color: 'purple',
    comment: '<p>Idea: weekly low-stakes quizzes in my tutorial groups, spread over the following week.</p>',
    tags: ['teaching'],
  },
  {
    text: 'It took place in a single course at one institution, and the final test was given only one month after the last session.',
    action: 'highlightNote',
    color: 'pink',
    comment: '<p>A limitation to mention: one course, and only one month.</p>',
    tags: ['limitations'],
  },
]

const DRAFT = `<h2>Why students should test themselves</h2>
<p>Rereading is still the most common way to revise, yet retrieving what has been learnt leads to better long-term learning.</p>
<blockquote><p>“information that is retrieved from memory is remembered better than information that is only studied again” (Sample &amp; Example, 2025, p. 45)</p></blockquote>
<p>Spreading the practice out over days makes the benefit larger still: in Sample and Example’s course, spaced retrieval practice left students with 64% of the key ideas a month later, against 38% after rereading (2025, p. 46).</p>
<p><em>To do:</em> find a second study that follows students for longer than a month.</p>`

// -- driving the app ---------------------------------------------------------------------

const J = JSON.stringify

async function main() {
  const paperFile = path.join(work, 'Sample and Example 2025 - Retrieval practice and long-term retention.pdf')
  const { pages, figure } = await makePaper(paperFile)
  console.log(`paper: ${pages} pages, figure on page ${figure.page}`)

  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) throw new Error('Build the app first: npm run build')
  const app = spawn(electron, ['.', `--remote-debugging-port=${PORT}`], {
    cwd: root,
    env: { ...process.env, FRN_USER_DATA: path.join(work, 'profile') },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  app.stdout.on('data', (d) => process.stdout.write(`[app] ${d}`))
  app.stderr.on('data', (d) => {
    const s = String(d)
    if (!/DevTools listening|GPU|gpu_|Autofill/.test(s)) process.stdout.write(`[app] ${s}`)
  })

  const c = await connect(PORT, (t) => t.type === 'page' && t.url.startsWith('app://'))
  try {
    await c.until('the app', () => c.evaluate(`!!window.__frn && !!window.__frn.ui.useUi.getState().settings`))
    await c.evaluate(SELECT_PHRASE)
    await c.evaluate(`window.__frn.ui.updateSettings({ focusCommentOnAdd: false })`)
    const F = 'window.__frn'

    // The project, its folders and the paper.
    const created = await c.evaluate(`${F}.actions.createProject(${J(work)}, ${J(PROJECT)}, true)`)
    if (!created) throw new Error('the project was not created')
    const folder = async (name, parent) =>
      c.evaluate(`(async () => {
        const a = ${F}.actions
        a.newFolder(${J(parent)})
        const m = ${F}.store.getProject().manifest
        const f = m.items[m.items.length - 1]
        await a.renameItem(f.id, ${J(name)})
        ${F}.ui.useUi.setState({ renaming: null })
        return f.id
      })()`)
    const papers = await folder('Papers', null)
    const writing = await folder('Writing', null)
    await c.evaluate(`${F}.actions.importPaths([${J(paperFile)}], ${J(papers)})`)
    await c.until('the import', () => c.evaluate(`${F}.store.getProject().manifest.items.some((i) => i.type === 'pdf')`))
    const itemId = await c.evaluate(`${F}.store.getProject().manifest.items.find((i) => i.type === 'pdf').id`)
    // The details are read from the PDF in the background; wait, then give the full reference.
    await sleep(2500)
    await c.evaluate(`(async () => {
      ${F}.actions.updateMeta(${J(itemId)}, {
        kind: 'article',
        title: ${J(TITLE)},
        authors: [{ family: 'Sample', given: 'Clara' }, { family: 'Example', given: 'David' }],
        year: '2025',
        publication: 'Journal of Sample Studies',
        volume: '12',
        issue: '3',
        pages: '45–47',
        abstract: ${J(ABSTRACT)},
      })
      ${F}.store.editManifest((m) => ({
        ...m,
        description: 'A sample: one paper with highlights, notes and a snapshot of its figure, and a note page that quotes it. Double-click a note to see its place in the paper, or double-click a highlight to see its note.',
        colorLabels: ${J(COLOUR_MEANINGS)},
      }))
      await ${F}.store.saveTree()
    })()`)

    // Open the paper and make each note the way a reader would: select, then choose.
    await c.evaluate(`${F}.actions.selectItem(${J(itemId)})`)
    await c.until('the paper on screen', () => c.evaluate(`${F}.viewerBus.get()?.itemId === ${J(itemId)} && document.querySelectorAll('.page[data-page-number="1"] .textLayer span').length > 20`), 60000)
    await sleep(800)
    const count = () => c.evaluate(`${F}.store.getProject().notes[${J(itemId)}].entries.length`)
    const showPage = async (p) => {
      await c.evaluate(`${F}.viewerBus.get().goToPage(${p})`)
      await c.until(`page ${p}`, () => c.evaluate(`document.querySelectorAll('.page[data-page-number="${p}"] .textLayer span').length > 10`), 20000)
      await sleep(500)
    }
    const selectAnywhere = async (text) => {
      for (let p = 1; p <= pages; p++) {
        await showPage(p)
        if ((await c.evaluate(`window.__selectPhrase(${p}, ${J(text)})`)) === 'ok') return p
      }
      throw new Error(`“${text.slice(0, 40)}…” was not found in the paper`)
    }
    for (const passage of PASSAGES) {
      await selectAnywhere(passage.text)
      await c.evaluate(`${F}.ui.useUi.setState({ color: ${J(passage.color)} })`)
      const before = await count()
      const done = await c.evaluate(`${F}.viewerBus.get().applySelection(${J(passage.action)})`)
      if (!done) throw new Error(`nothing was made from “${passage.text.slice(0, 40)}…”`)
      await c.until('the new note', async () => (await count()) > before)
      if (passage.comment) {
        await c.until('its picture', () => c.evaluate(`!!${F}.store.getProject().notes[${J(itemId)}].entries.at(-1).screenshot`), 15000)
        await c.evaluate(`(() => {
          const e = ${F}.store.getProject().notes[${J(itemId)}].entries.at(-1)
          ${F}.store.updateEntry(${J(itemId)}, e.id, { comment: ${J(passage.comment)}, tags: ${J(passage.tags ?? [])} })
        })()`)
      }
      await c.evaluate(`document.getSelection().removeAllRanges()`)
    }

    // A snapshot of the figure: the area tool, dragged over it.
    await showPage(figure.page)
    await c.evaluate(`${F}.ui.useUi.setState({ tool: 'area', color: 'purple' })`)
    const box = await c.evaluate(`(() => {
      const sc = document.querySelector('.pdf-scroll')
      const layer = document.querySelector('.page[data-page-number="${figure.page}"] .textLayer')
      let b = layer.getBoundingClientRect()
      const s = sc.getBoundingClientRect()
      sc.scrollTop += b.top + ${figure.y} * b.height - (s.top + 60)
      b = layer.getBoundingClientRect()
      return { x0: b.left + ${figure.x - 0.004} * b.width, y0: b.top + ${figure.y - 0.004} * b.height, x1: b.left + ${figure.x + figure.w + 0.004} * b.width, y1: b.top + ${figure.y + figure.h + 0.004} * b.height }
    })()`)
    await sleep(400)
    const before = await count()
    await c.mouse('mouseMoved', box.x0, box.y0, { button: 'none' })
    await c.mouse('mousePressed', box.x0, box.y0)
    for (let i = 1; i <= 12; i++) await c.mouse('mouseMoved', box.x0 + ((box.x1 - box.x0) * i) / 12, box.y0 + ((box.y1 - box.y0) * i) / 12, { buttons: 1 })
    await c.mouse('mouseReleased', box.x1, box.y1)
    await c.until('the snapshot', async () => (await count()) > before, 15000)
    await c.until('its picture', () => c.evaluate(`!!${F}.store.getProject().notes[${J(itemId)}].entries.at(-1).screenshot`), 15000)
    await c.evaluate(`(() => {
      const e = ${F}.store.getProject().notes[${J(itemId)}].entries.at(-1)
      ${F}.store.updateEntry(${J(itemId)}, e.id, { comment: '<p>Figure 1, for the slides of my presentation.</p>', tags: ['figure'] })
      ${F}.ui.useUi.setState({ tool: 'select', color: 'yellow' })
    })()`)

    // A note of the reader's own, on the last page.
    await showPage(pages)
    await c.evaluate(`(async () => {
      await ${F}.actions.addOwnNote(${J(itemId)})
      const e = ${F}.store.getProject().notes[${J(itemId)}].entries.at(-1)
      ${F}.store.updateEntry(${J(itemId)}, e.id, {
        comment: '<p><strong>Summary:</strong> spaced retrieval beat massed retrieval and rereading, and the benefit was largest when students had to apply what they had learnt.</p>',
        tags: ['summary'],
      })
    })()`)

    // A note page that quotes the paper.
    const draft = await c.evaluate(`(async () => {
      await ${F}.actions.newNotePage(${J(writing)})
      const m = ${F}.store.getProject().manifest
      const page = m.items[m.items.length - 1]
      ${F}.ui.useUi.setState({ renaming: null })
      await ${F}.actions.renameItem(page.id, 'Literature review draft')
      ${F}.store.editNotes(page.id, (d) => ({ ...d, page: ${J(DRAFT)} }))
      return page.id
    })()`)

    // Show the paper when the sample opens, then save and close.
    await c.evaluate(`${F}.actions.selectItem(${J(itemId)})`)
    await sleep(1500)
    await c.evaluate(`${F}.store.saveNow()`)
    const summary = await c.evaluate(`(() => {
      const p = ${F}.store.getProject()
      return p.notes[${J(itemId)}].entries.map((e) => ({ kind: e.kind, listed: e.listed, page: e.anchor?.page, label: e.anchor?.pageLabel, para: e.anchor?.paragraph, section: e.anchor?.section, shot: !!e.screenshot, quote: (e.quote ?? '').slice(0, 50) }))
    })()`)
    console.table(summary)
    if (!draft) throw new Error('the note page was not made')
    await c.evaluate(`${F}.actions.closeProject()`)
    if (c.errors.length) console.log('page errors:', c.errors)
  } finally {
    c.close()
    app.kill()
  }
  await sleep(1500)

  // Into resources/sample, replacing any sample made before.
  const target = path.join(root, 'resources', 'sample')
  fs.rmSync(target, { recursive: true, force: true })
  fs.mkdirSync(target, { recursive: true })
  fs.cpSync(path.join(work, PROJECT), path.join(target, PROJECT), { recursive: true })
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
  console.log(`sample project written to ${path.join(target, PROJECT)}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
