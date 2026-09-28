/**
 * Makes the sample project that the start screen and Help, Open the Sample
 * Project offer. Three short papers, a web page and a picture, all clearly
 * marked as fictional, are imported into a new project by the app itself,
 * with highlights, notes, snapshots, a captured website and note pages, each
 * made through the app's own commands so that pages, paragraphs, sections and
 * pictures are exactly what the app records. The finished project is copied
 * to resources/sample/, which the installers include.
 *
 *   npm run build && npm run sample
 *
 * The website capture needs the internet; without it the sample is made
 * without the captured website.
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
const WEBSITE = 'https://freedomsoft.uk/freedomresearchnotes'

// -- the papers ---------------------------------------------------------------------------

/**
 * Each paper: how it looks, what it says, its details, and the notes made on
 * it. The first is the one the smoke test works with: keep its text and notes.
 */
const PAPERS = [
  {
    file: 'Sample and Example 2025 - Retrieval practice and long-term retention.pdf',
    folder: 'Retrieval practice',
    firstPage: 45,
    header: 'Journal of Sample Studies, 12(3), 45–47 (2025)',
    running: ['SAMPLE AND EXAMPLE', 'RETRIEVAL PRACTICE AND RETENTION'],
    title: 'Retrieval Practice and Long-Term Retention in Introductory Statistics',
    authors: 'Clara Sample and David Example',
    affiliation: 'Department of Education, Example University; School of Psychology, Sample College',
    fiction: 'This is a fictional paper, written to show how FreedomResearchNotes works. Its authors, study and data are invented.',
    abstract:
      'Students often reread their notes to prepare for examinations, although testing oneself is known to produce more durable learning. This sample study compared three ways of revising for an introductory statistics course: rereading, massed retrieval practice and spaced retrieval practice. One hundred and twenty undergraduates took part over six weeks. On a final test given one month after the last session, students who practised retrieval at spaced intervals recalled 64% of the key ideas, against 47% after massed retrieval and 38% after rereading. The advantage held for both definitions and worked problems. We discuss why spacing and retrieval work together, and what this means for the design of revision schedules.',
    keywords: 'retrieval practice; spacing effect; long-term retention; statistics education',
    body: [
      ['h1', '1. Introduction'],
      ['p', 'Few findings in the psychology of learning are as robust as the testing effect: information that is retrieved from memory is remembered better than information that is only studied again. Yet surveys of students repeatedly find that rereading and highlighting remain the most popular ways to revise, perhaps because they feel fluent and require little effort.'],
      ['p', 'A second robust finding is the spacing effect. Study sessions that are spread out over time lead to better retention than the same amount of study crowded into a single session. Spacing is thought to help because each session requires the learner to reconstruct what was partly forgotten, which strengthens the memory more than easy repetition does.'],
      ['p', 'Although both effects are well known, fewer studies have combined them in a real course over several weeks. The present study asked whether spaced retrieval practice improves long-term retention in an introductory statistics course more than massed retrieval practice or rereading, and whether any benefit extends from definitions to worked problems.'],
      ['h1', '2. Method'],
      ['h2', '2.1 Participants'],
      ['p', 'One hundred and twenty first-year undergraduates (78 women and 42 men; mean age 19.4 years) enrolled in an introductory statistics course took part in exchange for course credit. They were randomly assigned to one of three revision conditions of forty students each.'],
      ['h2', '2.2 Materials and procedure'],
      ['p', 'Each week, students read a short text on one topic of the course, such as sampling distributions or confidence intervals. They then revised it in one of three ways. In the rereading condition, they read the text again. In the massed retrieval condition, they answered twelve short questions on the text in a single session on the same day. In the spaced retrieval condition, they answered the same twelve questions divided across three sessions held one, three and seven days after the reading.'],
      ['p', 'All students spent the same total time revising. One month after the sixth and final week, they took an unannounced test with forty questions: twenty on definitions, and twenty worked problems that required applying a concept to new data.'],
      ['h2', '2.3 Analysis'],
      ['p', 'Answers on the final test were scored by two raters who did not know which condition each student had been in. The raters agreed on 96% of answers, and the remaining disagreements were settled by discussion. The proportion of key ideas recalled was compared across the three conditions with a one-way analysis of variance.'],
      ['h1', '3. Results'],
      ['p', 'Figure 1 shows the proportion of key ideas recalled on the final test in each condition. Spaced retrieval practice produced the best retention (M = 64%, SD = 11), followed by massed retrieval practice (M = 47%, SD = 13) and rereading (M = 38%, SD = 12). A one-way analysis of variance confirmed that the conditions differed, F(2, 117) = 48.6, p < .001.'],
      ['chart', { caption: 'Figure 1. Proportion of key ideas recalled one month later, by revision condition.', bars: [['Rereading', 38], ['Massed retrieval', 47], ['Spaced retrieval', 64]] }],
      ['p', 'The advantage of spaced retrieval held for both kinds of question. On definitions it was 19 percentage points over rereading, and on worked problems it was 32 points, which suggests that retrieving a concept on several occasions also helps students to apply it in new situations.'],
      ['h1', '4. Discussion'],
      ['p', 'Retrieval practice and spacing appear to work together rather than separately. Each spaced session obliged students to recall material that had begun to fade, and this effortful retrieval seems to have made the knowledge both more durable and more flexible.'],
      ['p', 'The results carry a practical message for students and teachers: revision schedules should replace some rereading with short, spaced quizzes. Because the benefit was largest for worked problems, such quizzes may be especially useful in subjects where students must apply ideas rather than repeat them.'],
      ['p', 'The study has limitations. It took place in a single course at one institution, and the final test was given only one month after the last session. Future studies should follow students over a longer period and in other subjects.'],
      ['h1', 'References'],
      ['ref', 'Example, D. (2023). Why rereading feels effective. Sample Review of Learning, 4(1), 1–9.'],
      ['ref', 'Sample, C. (2024). Spacing in the classroom: A practical guide. Example Press.'],
    ],
    meta: {
      kind: 'article',
      authors: [{ family: 'Sample', given: 'Clara' }, { family: 'Example', given: 'David' }],
      year: '2025',
      publication: 'Journal of Sample Studies',
      volume: '12',
      issue: '3',
      pages: '45–47',
    },
    passages: [
      { text: 'information that is retrieved from memory is remembered better than information that is only studied again', action: 'highlightNote', color: 'yellow', comment: '<p>The testing effect in one sentence. A good opening for the literature review.</p>', tags: ['testing effect'] },
      { text: 'rereading and highlighting remain the most popular ways to revise', action: 'highlightNote', color: 'orange', comment: '<p>Is this still true for online courses? Look for a recent survey.</p>', tags: ['students'] },
      { text: 'perhaps because they feel fluent and require little effort', action: 'highlight', color: 'yellow' },
      { text: 'Study sessions that are spread out over time lead to better retention than the same amount of study crowded into a single session.', action: 'highlightNote', color: 'blue', comment: '<p>Definition of the <strong>spacing effect</strong>.</p>', tags: ['spacing effect', 'definition'] },
      { text: 'In the spaced retrieval condition, they answered the same twelve questions divided across three sessions held one, three and seven days after the reading.', action: 'highlightNote', color: 'green', comment: '<p>The spacing schedule: 1, 3 and 7 days after the reading. Could the same schedule work in my study?</p>', tags: ['method'] },
      { text: 'Spaced retrieval practice produced the best retention (M = 64%, SD = 11), followed by massed retrieval practice (M = 47%, SD = 13) and rereading (M = 38%, SD = 12).', action: 'highlightNote', color: 'yellow', comment: '<p>The main result: 26 points better than rereading, one month later.</p>', tags: ['results'] },
      { text: 'revision schedules should replace some rereading with short, spaced quizzes', action: 'highlightNote', color: 'purple', comment: '<p>Idea: weekly low-stakes quizzes in my tutorial groups, spread over the following week.</p>', tags: ['teaching'] },
      { text: 'It took place in a single course at one institution, and the final test was given only one month after the last session.', action: 'highlightNote', color: 'pink', comment: '<p>A limitation to mention: one course, and only one month.</p>', tags: ['limitations'] },
    ],
    snapshot: { color: 'purple', comment: '<p>Figure 1, for the slides of my presentation.</p>', tags: ['figure'] },
    ownNote: { comment: '<p><strong>Summary:</strong> spaced retrieval beat massed retrieval and rereading, and the benefit was largest when students had to apply what they had learnt.</p>', tags: ['summary'] },
  },
  {
    file: 'Demo and Model 2024 - Interleaved practice and transfer in introductory algebra.pdf',
    folder: 'Interleaving',
    firstPage: 112,
    header: 'Journal of Example Education, 8(2), 112–113 (2024)',
    running: ['DEMO AND MODEL', 'INTERLEAVED PRACTICE IN ALGEBRA'],
    title: 'Interleaved Practice and Transfer in Introductory Algebra',
    authors: 'Anna Demo and Ben Model',
    affiliation: 'Faculty of Education, Placeholder University',
    fiction: 'This is a fictional paper, written to show how FreedomResearchNotes works. Its authors, study and data are invented.',
    abstract:
      'Practice sets in mathematics textbooks usually group problems of one kind together. This sample study compared such blocked practice with interleaved practice, in which problems of different kinds are mixed, in two first-year algebra classes over four weeks. During practice, students in the blocked condition answered more problems correctly, but on a test one week later the students who had interleaved their practice did far better. Interleaving appears to teach students to choose a method as well as to carry it out.',
    keywords: 'interleaving; blocked practice; mathematics education; desirable difficulties',
    body: [
      ['h1', '1. Introduction'],
      ['p', 'Most mathematics textbooks present a lesson on one kind of problem followed by a set of problems of that kind. This blocked arrangement lets students apply the method just taught without having to decide which method a problem requires. In an interleaved arrangement, problems of several kinds are mixed together, so that each problem first requires the choice of a method.'],
      ['p', 'Interleaving often makes practice feel harder and less successful, which is one reason it is rarely used. It has been described as a desirable difficulty: a condition that slows learning during practice but improves what is retained afterwards.'],
      ['h1', '2. Method'],
      ['p', 'Two first-year algebra classes of thirty students each took part over four weeks. Both classes were taught the same four kinds of problem: linear equations, simultaneous equations, quadratic factorisation and inequalities. One class practised with blocked worksheets, each devoted to a single kind of problem. The other class used interleaved worksheets, in which each worksheet mixed the four kinds of problem in a random order. Both classes completed the same number of problems.'],
      ['h1', '3. Results'],
      ['p', 'Table 1 shows the percentage of problems answered correctly during practice and on a test given one week after the last lesson. The pattern reversed between the two measures.'],
      ['table', { caption: 'Table 1. Percentage of problems answered correctly, by condition.', head: ['Condition', 'During practice', 'Test one week later'], rows: [['Blocked practice', '89%', '38%'], ['Interleaved practice', '64%', '63%']] }],
      ['p', 'During practice, the blocked class answered 89% of problems correctly and the interleaved class 64%. On the test one week later, the interleaved class answered 63% correctly against 38% for the blocked class, a difference of 25 percentage points.'],
      ['h1', '4. Discussion'],
      ['p', 'The results suggest that performance during practice is a poor guide to what has been learnt. Blocked practice produced fluent performance that did not last, while interleaved practice produced errors during practice and better retention. Because each interleaved problem required students to recognise its kind before solving it, interleaving may train the choice of a method as well as its execution.'],
      ['p', 'The sample was small and came from a single school, and only two classes took part. A study with more classes, assigned to the two conditions at random, would be needed before firm conclusions are drawn.'],
      ['h1', 'References'],
      ['ref', 'Model, B. (2021). Memory and the student. Placeholder Press.'],
    ],
    meta: {
      kind: 'article',
      authors: [{ family: 'Demo', given: 'Anna' }, { family: 'Model', given: 'Ben' }],
      year: '2024',
      publication: 'Journal of Example Education',
      volume: '8',
      issue: '2',
      pages: '112–113',
    },
    passages: [
      { text: 'It has been described as a desirable difficulty: a condition that slows learning during practice but improves what is retained afterwards.', action: 'highlightNote', color: 'blue', comment: '<p>Definition of a <strong>desirable difficulty</strong>.</p>', tags: ['definition', 'desirable difficulties'] },
      { text: 'each worksheet mixed the four kinds of problem in a random order', action: 'highlightNote', color: 'green', comment: '<p>How the interleaving was done: the four kinds of problem mixed at random on each worksheet.</p>', tags: ['method', 'interleaving'] },
      { text: 'On the test one week later, the interleaved class answered 63% correctly against 38% for the blocked class, a difference of 25 percentage points.', action: 'highlightNote', color: 'yellow', comment: '<p>The reversal: blocked practice looked better during practice (89%) but was far worse a week later.</p>', tags: ['results', 'interleaving'] },
      { text: 'performance during practice is a poor guide to what has been learnt', action: 'highlightNote', color: 'pink', comment: '<p>Quote this in the discussion chapter: students judge their learning by how practice feels.</p>', tags: ['desirable difficulties'] },
    ],
    snapshot: { color: 'purple', comment: '<p>Table 1 shows the reversal at a glance. Use it in the presentation.</p>', tags: ['figure', 'interleaving'] },
  },
  {
    file: 'Instance 2022 - Sleep and the consolidation of new learning.pdf',
    folder: 'Sleep',
    firstPage: 7,
    header: 'Sample Review of Learning, 3(1), 7–8 (2022)',
    running: ['INSTANCE', 'SLEEP AND NEW LEARNING'],
    title: 'Sleep and the Consolidation of New Learning: A Brief Review',
    authors: 'Carla Instance',
    affiliation: 'Centre for Sleep Studies, Example University',
    fiction: 'This is a fictional review, written to show how FreedomResearchNotes works. Its author and the findings it reports are invented.',
    abstract:
      'This brief sample review summarises what is known about the part sleep plays in learning. Memories are not fixed at the moment of study: they are stabilised over the hours that follow, a process known as consolidation, and much of it takes place during sleep. Studies in which learners either slept or stayed awake after studying find better recall after sleep, and the benefit is greatest for material that is later tested. The review closes with practical advice for students preparing for examinations.',
    keywords: 'sleep; memory consolidation; study habits',
    body: [
      ['h1', '1. What consolidation is'],
      ['p', 'Consolidation is the process by which a new and fragile memory becomes stable and resistant to interference. It continues for hours or days after learning, and it depends on the brain replaying recently acquired information, much of which happens during deep sleep.'],
      ['h1', '2. Evidence from studies of sleep'],
      ['p', 'In a typical study, participants learn a list of word pairs in the evening or in the morning and are tested twelve hours later, after either a night of sleep or a day awake. Across such studies, a night of sleep after learning improved recall by about 20% compared with an equal period awake. The benefit appears larger for material that learners expect to be tested on, which suggests that sleep favours memories judged to be important.'],
      ['p', 'Sleep before learning matters as well. Participants deprived of sleep for one night encode new information less well the next day, so that less is available to be consolidated at all.'],
      ['h1', '3. Implications for students'],
      ['p', 'The evidence gives little support to studying through the night before an examination. Students are likely to remember more if they study in the evening and sleep afterwards, and if they spread their study across several days, so that several nights of consolidation follow each session.'],
      ['p', 'Two cautions apply. Most studies have used simple materials, such as word pairs, rather than the connected knowledge of a university course, and most have measured recall within a day or two. How far the benefit of sleep carries over to examinations weeks later is less certain.'],
      ['h1', 'References'],
      ['ref', 'Model, B. (2021). Memory and the student. Placeholder Press.'],
    ],
    meta: {
      kind: 'article',
      authors: [{ family: 'Instance', given: 'Carla' }],
      year: '2022',
      publication: 'Sample Review of Learning',
      volume: '3',
      issue: '1',
      pages: '7–8',
    },
    passages: [
      { text: 'Consolidation is the process by which a new and fragile memory becomes stable and resistant to interference.', action: 'highlightNote', color: 'blue', comment: '<p>Definition of <strong>consolidation</strong>.</p>', tags: ['definition', 'sleep'] },
      { text: 'a night of sleep after learning improved recall by about 20% compared with an equal period awake', action: 'highlightNote', color: 'orange', comment: '<p>Which studies does the 20% come from? Look up the originals.</p>', tags: ['sleep', 'to check'] },
      { text: 'Students are likely to remember more if they study in the evening and sleep afterwards', action: 'note', color: 'purple', comment: '<p>Advice for the study skills handout.</p>', tags: ['teaching', 'sleep'] },
    ],
    ownNote: { comment: '<p><strong>Link:</strong> spreading study over several days also gives several nights of consolidation. This may be part of why spacing works (see Sample &amp; Example, 2025).</p>', tags: ['spacing effect', 'sleep'] },
  },
]

async function makePaper(spec, file) {
  const W = 595.28
  const H = 841.89
  const LEFT = 78
  const RIGHT = W - 78
  const TOP = H - 76
  const BOTTOM = 80

  const pdf = await PDFDocument.create()
  pdf.setTitle(spec.title)
  pdf.setAuthor(spec.meta.authors.map((a) => `${a.given} ${a.family}`).join('; '))
  pdf.setSubject(spec.fiction)
  pdf.setKeywords(spec.keywords.split('; '))
  pdf.setCreator('FreedomResearchNotes')
  pdf.setProducer('FreedomResearchNotes')
  pdf.setCreationDate(new Date(`${spec.meta.year}-06-02T09:00:00Z`))
  pdf.setModificationDate(new Date(`${spec.meta.year}-06-02T09:00:00Z`))

  const serif = await pdf.embedFont(StandardFonts.TimesRoman)
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold)
  const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic)
  const sans = await pdf.embedFont(StandardFonts.Helvetica)
  const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const INK = rgb(0.1, 0.1, 0.12)
  const GREY = rgb(0.4, 0.4, 0.44)
  const TEAL = rgb(0.05, 0.58, 0.53)
  const RULE = rgb(0.82, 0.84, 0.86)

  let page = null
  let y = 0
  let n = 0
  let area = null

  const newPage = () => {
    page = pdf.addPage([W, H])
    n++
    if (n === 1) page.drawText(spec.header, { x: LEFT, y: H - 42, size: 8.5, font: italic, color: GREY })
    else {
      page.drawText(spec.running[0], { x: LEFT, y: H - 42, size: 8, font: sans, color: GREY })
      page.drawText(spec.running[1], { x: RIGHT - sans.widthOfTextAtSize(spec.running[1], 8), y: H - 42, size: 8, font: sans, color: GREY })
    }
    // The page number printed at the foot, as a journal's pages run on from issue to issue.
    const label = String(spec.firstPage + n - 1)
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

  /** Room for something `h` points tall, on this page or the next. */
  const room = (h) => {
    if (y - h < BOTTOM) newPage()
  }

  const chart = ({ caption, bars }) => {
    const w = 320
    const h = 176
    room(h + 40)
    const x0 = (W - w) / 2
    const top = y - 4
    const bottom = top - h
    const axisX = x0 + 44
    const axisY = bottom + 26
    const plotH = h - 44
    page.drawRectangle({ x: x0, y: bottom, width: w, height: h, borderColor: RULE, borderWidth: 0.6 })
    for (const v of [0, 25, 50, 75]) {
      const gy = axisY + (v / 80) * plotH
      page.drawLine({ start: { x: axisX, y: gy }, end: { x: x0 + w - 14, y: gy }, thickness: 0.4, color: rgb(0.86, 0.88, 0.9) })
      const t = `${v}%`
      page.drawText(t, { x: axisX - 6 - sans.widthOfTextAtSize(t, 7.5), y: gy - 2.5, size: 7.5, font: sans, color: GREY })
    }
    page.drawLine({ start: { x: axisX, y: axisY }, end: { x: x0 + w - 14, y: axisY }, thickness: 0.8, color: GREY })
    const slot = (x0 + w - 14 - axisX) / bars.length
    bars.forEach(([name, value], i) => {
      const bh = (value / 80) * plotH
      const bx = axisX + slot * i + slot * 0.22
      const bw = slot * 0.56
      page.drawRectangle({ x: bx, y: axisY, width: bw, height: bh, color: i === bars.length - 1 ? TEAL : rgb(0.6, 0.66, 0.7) })
      const v = `${value}%`
      page.drawText(v, { x: bx + bw / 2 - sansBold.widthOfTextAtSize(v, 8) / 2, y: axisY + bh + 4, size: 8, font: sansBold, color: INK })
      page.drawText(name, { x: bx + bw / 2 - sans.widthOfTextAtSize(name, 7.5) / 2, y: axisY - 12, size: 7.5, font: sans, color: INK })
    })
    area = { page: n, x: x0 / W, y: (H - top) / H, w: w / W, h: h / H }
    y = bottom - 8
    block(caption, { font: italic, size: 9.5, lead: 12.5, after: 12, center: true })
  }

  const table = ({ caption, head, rows }) => {
    const w = RIGHT - LEFT - 40
    const rowH = 20
    const h = rowH * (rows.length + 1) + 30
    room(h + 20)
    const x0 = LEFT + 20
    const top = y - 2
    block(caption, { font: italic, size: 9.5, lead: 12.5, after: 4, indent: 20 })
    const cols = [x0, x0 + w * 0.42, x0 + w * 0.71]
    const line = (yy, thick) => page.drawLine({ start: { x: x0, y: yy }, end: { x: x0 + w, y: yy }, thickness: thick, color: INK })
    line(y, 0.9)
    const rowText = (cells, font) => {
      cells.forEach((c, i) => page.drawText(c, { x: cols[i] + 4, y: y - 14, size: 9.5, font, color: INK }))
      y -= rowH
    }
    rowText(head, sansBold)
    line(y, 0.5)
    for (const r of rows) rowText(r, sans)
    line(y, 0.9)
    area = { page: n, x: (x0 - 4) / W, y: (H - top) / H, w: (w + 8) / W, h: (top - y + 6) / H }
    y -= 14
  }

  newPage()
  block(spec.title, { font: bold, size: 19, lead: 24, before: 8, after: 10, center: true })
  block(spec.authors, { size: 12, lead: 16, after: 2, center: true })
  block(spec.affiliation, { font: italic, size: 9.5, lead: 13, after: 8, center: true })
  block(spec.fiction, { font: italic, size: 8.5, lead: 11, after: 16, center: true, color: TEAL })
  block('Abstract', { font: bold, size: 11, lead: 15, after: 6, indent: 30 })
  block(spec.abstract, { size: 10, lead: 13.6, after: 8, indent: 30, right: 30 })
  block(`Keywords: ${spec.keywords}`, { font: italic, size: 10, lead: 13.6, after: 20, indent: 30, right: 30 })
  for (const [kind, content] of spec.body) {
    if (kind === 'h1') block(content, { font: bold, size: 13, lead: 17, before: 8, after: 7 })
    else if (kind === 'h2') block(content, { font: italic, size: 11, lead: 15.2, before: 2, after: 8 })
    else if (kind === 'p') block(content)
    else if (kind === 'chart') chart(content)
    else if (kind === 'table') table(content)
    else if (kind === 'ref') block(content, { size: 9.5, lead: 12.8, after: 5 })
  }
  fs.writeFileSync(file, await pdf.save())
  return { pages: n, area }
}

// -- the web page ---------------------------------------------------------------------------

const PAGE_FILE = 'Why spacing works.html'
const PAGE_FOLDER = 'why-spacing-works_files'
const PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Why spacing works | Example Learning Blog</title>
<meta name="citation_title" content="Why spacing works">
<meta name="citation_author" content="Reader, Ada">
<meta name="citation_publication_date" content="2024/03/01">
<meta property="og:site_name" content="Example Learning Blog">
<link rel="stylesheet" href="${PAGE_FOLDER}/style.css">
</head>
<body>
<article>
<p class="fiction">A fictional article, written to show how FreedomResearchNotes works.</p>
<h1>Why spacing works</h1>
<p class="by">Ada Reader, Example Learning Blog, 1 March 2024</p>
<p>Most of us revise the way we were taught at school: read the chapter again, and then again the night before the test. It feels productive, because the material looks more familiar each time. Familiarity, however, is not the same as being able to recall something when it is needed.</p>
<h2>Forgetting helps</h2>
<p>When a review comes after some forgetting, the effort of recalling strengthens the memory more than an easy repetition would. Each review also slows the rate at which the material is forgotten afterwards, so that the gaps between reviews can grow longer.</p>
<figure><img src="${PAGE_FOLDER}/forgetting-curve.png" alt="A sketch of a forgetting curve that falls after learning and rises again at each review" width="600"><figcaption>Each review lifts what is remembered, and it then fades more slowly.</figcaption></figure>
<h2>How to space your revision</h2>
<ul>
<li>Review new material the next day, then after three days, then after a week.</li>
<li>Test yourself instead of rereading: close the book and write down what you remember.</li>
<li>Mix topics within a session rather than finishing one before starting the next.</li>
</ul>
</article>
</body>
</html>
`
const PAGE_CSS =
  'body{font-family:Georgia,"Times New Roman",serif;max-width:680px;margin:40px auto;padding:0 20px;color:#222;line-height:1.6}h1{color:#0f766e;font-size:2.2em;margin:.2em 0}h2{margin-top:1.6em}.by{color:#666;font-style:italic}.fiction{font-size:.85em;color:#0f766e;font-style:italic}figure{margin:1.5em 0}img{max-width:100%;height:auto;border:1px solid #ddd}figcaption{color:#666;font-size:.9em}'

/** A sketch of forgetting and review, drawn in the app's page and returned as a PNG. */
const DRAW_CURVE = `(() => {
  const c = document.createElement('canvas')
  c.width = 1200
  c.height = 780
  const g = c.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, c.width, c.height)
  const L = 120, R = 1140, T = 170, B = 640
  g.fillStyle = '#1f2937'
  g.font = 'bold 34px Georgia, serif'
  g.fillText('Forgetting and review', L, 60)
  g.font = 'italic 20px Georgia, serif'
  g.fillStyle = '#6b7280'
  g.fillText('A sketch for illustration, not data', L, 92)
  g.strokeStyle = '#e5e7eb'
  g.lineWidth = 1
  g.font = '18px Arial, sans-serif'
  g.fillStyle = '#6b7280'
  for (let v = 0; v <= 100; v += 25) {
    const y = B - (v / 100) * (B - T)
    g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke()
    g.fillText(v + '%', L - 58, y + 6)
  }
  g.strokeStyle = '#374151'
  g.lineWidth = 2
  g.beginPath(); g.moveTo(L, T - 10); g.lineTo(L, B); g.lineTo(R, B); g.stroke()
  const days = 14
  const X = (d) => L + (d / days) * (R - L)
  const Y = (p) => B - p * (B - T)
  for (let d = 0; d <= days; d += 1) {
    g.fillStyle = '#6b7280'
    if (d % 2 === 0) g.fillText(String(d), X(d) - 6, B + 30)
  }
  g.fillStyle = '#374151'
  g.font = '20px Arial, sans-serif'
  g.fillText('Days after learning', (L + R) / 2 - 90, B + 70)
  g.save(); g.translate(40, (T + B) / 2 + 60); g.rotate(-Math.PI / 2); g.fillText('Remembered', 0, 0); g.restore()
  const reviews = [1, 3, 7]
  const rates = [0.9, 0.45, 0.22, 0.1]
  // Without reviews: one steep fall.
  g.setLineDash([10, 8]); g.strokeStyle = '#9ca3af'; g.lineWidth = 3
  g.beginPath()
  for (let t = 0; t <= days; t += 0.05) { const p = 0.18 + 0.82 * Math.exp(-rates[0] * t); t === 0 ? g.moveTo(X(t), Y(p)) : g.lineTo(X(t), Y(p)) }
  g.stroke(); g.setLineDash([])
  // With reviews: each lifts recall back up, and it fades more slowly afterwards.
  g.strokeStyle = '#0d9488'; g.lineWidth = 5
  g.beginPath()
  let start = 0, k = 0
  const segs = [...reviews, days]
  for (const end of segs) {
    for (let t = start; t <= end + 0.001; t += 0.05) { const p = 0.18 + 0.82 * Math.exp(-rates[k] * (t - start)); (t === start && k === 0) ? g.moveTo(X(t), Y(p)) : g.lineTo(X(t), Y(p)) }
    if (end < days) g.lineTo(X(end), Y(1))
    start = end; k++
  }
  g.stroke()
  g.font = 'bold 18px Arial, sans-serif'
  reviews.forEach((d, i) => {
    g.fillStyle = '#0f766e'
    g.beginPath(); g.arc(X(d), Y(1), 7, 0, Math.PI * 2); g.fill()
    g.fillText('Review ' + (i + 1), X(d) - 36, Y(1) - 18)
  })
  g.font = '18px Arial, sans-serif'
  g.fillStyle = '#0d9488'; g.fillRect(R - 330, T + 8, 34, 5)
  g.fillStyle = '#374151'; g.fillText('With reviews on days 1, 3 and 7', R - 286, T + 17)
  g.setLineDash([10, 8]); g.strokeStyle = '#9ca3af'; g.lineWidth = 3
  g.beginPath(); g.moveTo(R - 330, T + 46); g.lineTo(R - 296, T + 46); g.stroke(); g.setLineDash([])
  g.fillText('Without reviews', R - 286, T + 52)
  return c.toDataURL('image/png').split(',')[1]
})()`

// -- the rest of the project -----------------------------------------------------------------

const COLOUR_MEANINGS = {
  yellow: 'Key finding',
  green: 'Method',
  blue: 'Definition',
  pink: 'Question or critique',
  purple: 'Idea for my work',
  orange: 'To check',
}

const DRAFT = `<h2>Why students should test themselves</h2>
<p>Rereading is still the most common way to revise, yet retrieving what has been learnt leads to better long-term learning.</p>
<blockquote><p>“information that is retrieved from memory is remembered better than information that is only studied again” (Sample &amp; Example, 2025, p. 45)</p></blockquote>
<p>Spreading the practice out over days makes the benefit larger still: in Sample and Example’s course, spaced retrieval practice left students with 64% of the key ideas a month later, against 38% after rereading (2025, p. 46). Mixing kinds of problem helps in a similar way. In Demo and Model’s algebra classes, interleaved practice looked worse during practice but was far better a week later (2024, p. 113), a reminder that “performance during practice is a poor guide to what has been learnt” (p. 113).</p>
<p>Sleep may be part of the story: a night of sleep after study helps new memories to settle (Instance, 2022, p. 7), and spaced study brings more nights between sessions.</p>
<p><em>To do:</em> find a study that follows students for longer than a month.</p>`

const MEETING = `<h2>Meeting with my supervisor</h2>
<p><strong>Agreed</strong></p>
<ul>
<li>Chapter 2 will be organised around three ideas: retrieval, spacing and interleaving.</li>
<li>Look for studies with delays longer than one month.</li>
<li>Draft the method section before the next meeting.</li>
</ul>
<p><strong>Questions to ask next time</strong></p>
<ol>
<li>Should sleep have a section of its own, or be part of the discussion?</li>
<li>Which journals should I search first?</li>
</ol>`

// -- driving the app ---------------------------------------------------------------------------

const J = JSON.stringify

/** Selects a phrase in the web page shown in the document panel. */
const SELECT_IN_PAGE = `window.__selectInPage = (phrase) => {
  const frame = document.querySelector('iframe')
  const d = frame && frame.contentDocument
  if (!d) return 'no page'
  const walker = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const i = node.data.indexOf(phrase)
    if (i < 0) continue
    const r = d.createRange()
    r.setStart(node, i)
    r.setEnd(node, i + phrase.length)
    const sel = frame.contentWindow.getSelection()
    sel.removeAllRanges()
    sel.addRange(r)
    return 'ok'
  }
  return 'not found'
}`

async function main() {
  const made = []
  for (const spec of PAPERS) {
    const file = path.join(work, spec.file)
    const { pages, area } = await makePaper(spec, file)
    made.push({ spec, file, pages, area })
    console.log(`paper: ${spec.file} (${pages} pages${area ? `, figure or table on page ${area.page}` : ''})`)
  }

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
  const F = 'window.__frn'
  try {
    await c.until('the app', () => c.evaluate(`!!window.__frn && !!window.__frn.ui.useUi.getState().settings`))
    await c.evaluate(SELECT_PHRASE)
    await c.evaluate(SELECT_IN_PAGE)
    await c.evaluate(`${F}.ui.updateSettings({ focusCommentOnAdd: false })`)

    // The project and its folders.
    if (!(await c.evaluate(`${F}.actions.createProject(${J(work)}, ${J(PROJECT)}, true)`))) throw new Error('the project was not created')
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
    const literature = await folder('Literature', null)
    const web = await folder('Web sources', null)
    const figures = await folder('Figures', null)
    const writing = await folder('Writing', null)

    // The papers, each in a folder of its own inside Literature. The first is imported first.
    for (const m of made) {
      m.folder = await folder(m.spec.folder, literature)
      const before = await c.evaluate(`${F}.store.getProject().manifest.items.length`)
      await c.evaluate(`${F}.actions.importPaths([${J(m.file)}], ${J(m.folder)})`)
      await c.until(`the import of ${m.spec.file}`, async () => (await c.evaluate(`${F}.store.getProject().manifest.items.length`)) > before)
      m.id = await c.evaluate(`${F}.store.getProject().manifest.items.find((i) => i.type === 'pdf' && i.parent === ${J(m.folder)}).id`)
    }
    // The details are read from each PDF in the background; wait, then give the full references.
    await sleep(4000)
    for (const m of made) {
      await c.evaluate(`${F}.actions.updateMeta(${J(m.id)}, ${J({ ...m.spec.meta, title: m.spec.title, abstract: m.spec.abstract })})`)
    }
    await c.evaluate(`(async () => {
      ${F}.store.editManifest((m) => ({
        ...m,
        description: 'A sample: three short papers, a web page, a picture and a captured website, with highlights, notes, snapshots and note pages. Double-click a note to see its place, or double-click a highlight to see its note.',
        colorLabels: ${J(COLOUR_MEANINGS)},
      }))
      await ${F}.store.saveTree()
    })()`)

    // Helpers for making notes the way a reader would.
    const lastEntry = (itemId) => `${F}.store.getProject().notes[${J(itemId)}].entries.at(-1)`
    const count = (itemId) => c.evaluate(`${F}.store.getProject().notes[${J(itemId)}].entries.length`)
    const describe = async (itemId, comment, tags) => {
      await c.evaluate(`(() => {
        const e = ${lastEntry(itemId)}
        ${F}.store.updateEntry(${J(itemId)}, e.id, { comment: ${J(comment)}, tags: ${J(tags ?? [])} })
      })()`)
    }
    const open = async (itemId, ready) => {
      await c.evaluate(`${F}.actions.selectItem(${J(itemId)})`)
      await c.until('the source on screen', () => c.evaluate(`${F}.viewerBus.get()?.itemId === ${J(itemId)} && (${ready})`), 60000)
      await sleep(800)
    }
    const showPage = async (p) => {
      await c.evaluate(`${F}.viewerBus.get().goToPage(${p})`)
      await c.until(`page ${p}`, () => c.evaluate(`document.querySelectorAll('.page[data-page-number="${p}"] .textLayer span').length > 2`), 20000)
      await sleep(500)
    }
    /** Drags the mouse over a box given in client coordinates. */
    const drag = async (box) => {
      await c.mouse('mouseMoved', box.x0, box.y0, { button: 'none' })
      await c.mouse('mousePressed', box.x0, box.y0)
      for (let i = 1; i <= 12; i++) await c.mouse('mouseMoved', box.x0 + ((box.x1 - box.x0) * i) / 12, box.y0 + ((box.y1 - box.y0) * i) / 12, { buttons: 1 })
      await c.mouse('mouseReleased', box.x1, box.y1)
    }

    for (const m of made) {
      const id = m.id
      await open(id, `document.querySelectorAll('.page[data-page-number="1"] .textLayer span').length > 20`)
      for (const passage of m.spec.passages) {
        let found = 0
        for (let p = 1; p <= m.pages && !found; p++) {
          await showPage(p)
          if ((await c.evaluate(`window.__selectPhrase(${p}, ${J(passage.text)})`)) === 'ok') found = p
        }
        if (!found) throw new Error(`“${passage.text.slice(0, 40)}…” was not found in ${m.spec.file}`)
        await c.evaluate(`${F}.ui.useUi.setState({ color: ${J(passage.color)} })`)
        const before = await count(id)
        if (!(await c.evaluate(`${F}.viewerBus.get().applySelection(${J(passage.action)})`))) throw new Error(`nothing was made from “${passage.text.slice(0, 40)}…”`)
        await c.until('the new note', async () => (await count(id)) > before)
        await c.until('its picture', () => c.evaluate(`!!${lastEntry(id)}.screenshot`), 15000)
        if (passage.comment) await describe(id, passage.comment, passage.tags)
        await c.evaluate(`document.getSelection().removeAllRanges()`)
      }

      // A snapshot of the figure or table: the area tool, dragged over it.
      if (m.spec.snapshot && m.area) {
        const a = m.area
        await showPage(a.page)
        await c.evaluate(`${F}.ui.useUi.setState({ tool: 'area', color: ${J(m.spec.snapshot.color)} })`)
        const box = await c.evaluate(`(() => {
          const sc = document.querySelector('.pdf-scroll')
          const layer = document.querySelector('.page[data-page-number="${a.page}"] .textLayer')
          let b = layer.getBoundingClientRect()
          const s = sc.getBoundingClientRect()
          sc.scrollTop += b.top + ${a.y} * b.height - (s.top + 60)
          b = layer.getBoundingClientRect()
          return { x0: b.left + ${a.x - 0.004} * b.width, y0: b.top + ${a.y - 0.004} * b.height, x1: b.left + ${a.x + a.w + 0.004} * b.width, y1: b.top + ${a.y + a.h + 0.004} * b.height }
        })()`)
        await sleep(400)
        const before = await count(id)
        await drag(box)
        await c.until('the snapshot', async () => (await count(id)) > before, 15000)
        await c.until('its picture', () => c.evaluate(`!!${lastEntry(id)}.screenshot`), 15000)
        await describe(id, m.spec.snapshot.comment, m.spec.snapshot.tags)
        await c.evaluate(`${F}.ui.useUi.setState({ tool: 'select', color: 'yellow' })`)
      }

      // A note of the reader's own, on the last page.
      if (m.spec.ownNote) {
        await showPage(m.pages)
        await c.evaluate(`${F}.ui.useUi.setState({ color: 'yellow' })`)
        await c.evaluate(`${F}.actions.addOwnNote(${J(id)})`)
        await describe(id, m.spec.ownNote.comment, m.spec.ownNote.tags)
      }
    }

    // A picture, drawn here, with a note on part of it.
    const png = await c.evaluate(DRAW_CURVE)
    const pictureFile = path.join(work, 'Forgetting curve.png')
    fs.writeFileSync(pictureFile, Buffer.from(png, 'base64'))
    await c.evaluate(`${F}.actions.importPaths([${J(pictureFile)}], ${J(figures)})`)
    await c.until('the picture', () => c.evaluate(`${F}.store.getProject().manifest.items.some((i) => i.type === 'image')`))
    const pictureId = await c.evaluate(`${F}.store.getProject().manifest.items.find((i) => i.type === 'image').id`)
    await c.evaluate(`${F}.actions.updateMeta(${J(pictureId)}, ${J({ kind: 'other', title: 'Forgetting and review: a sketch', year: '2025' })})`)
    await open(pictureId, `!!document.querySelector('img[crossorigin]')?.naturalWidth`)
    await c.evaluate(`${F}.ui.useUi.setState({ color: 'green' })`)
    const stage = await c.evaluate(`(() => { const b = document.querySelector('img[crossorigin]').parentElement.getBoundingClientRect(); return { left: b.left, top: b.top, width: b.width, height: b.height } })()`)
    // Around the first review, where the curve is lifted back up.
    await drag({ x0: stage.left + stage.width * 0.12, y0: stage.top + stage.height * 0.16, x1: stage.left + stage.width * 0.35, y1: stage.top + stage.height * 0.62 })
    await c.until('the note on the picture', async () => (await count(pictureId)) > 0, 15000)
    await c.until('its picture', () => c.evaluate(`!!${lastEntry(pictureId)}.screenshot`), 15000)
    await describe(pictureId, '<p>Each review lifts recall back up, and it fades more slowly afterwards: the idea behind spaced practice.</p>', ['spacing effect', 'figure'])

    // A saved web page, with its picture and style in a folder beside it.
    const pageDir = path.join(work, 'web page')
    fs.mkdirSync(path.join(pageDir, PAGE_FOLDER), { recursive: true })
    fs.writeFileSync(path.join(pageDir, PAGE_FILE), PAGE_HTML)
    fs.writeFileSync(path.join(pageDir, PAGE_FOLDER, 'style.css'), PAGE_CSS)
    fs.copyFileSync(pictureFile, path.join(pageDir, PAGE_FOLDER, 'forgetting-curve.png'))
    await c.evaluate(`${F}.actions.importPaths([${J(path.join(pageDir, PAGE_FILE))}], ${J(web)})`)
    await c.until('the web page', () => c.evaluate(`${F}.store.getProject().manifest.items.some((i) => i.type === 'html')`))
    const pageId = await c.evaluate(`${F}.store.getProject().manifest.items.find((i) => i.type === 'html').id`)
    await sleep(1500)
    await c.evaluate(`${F}.actions.updateMeta(${J(pageId)}, ${J({ kind: 'webpage', title: 'Why spacing works', authors: [{ family: 'Reader', given: 'Ada' }], year: '2024', publication: 'Example Learning Blog' })})`)
    await open(pageId, `!!document.querySelector('iframe')?.contentDocument?.querySelector('h2')`)
    for (const [phrase, color, comment, tags] of [
      ['the effort of recalling strengthens the memory more than an easy repetition would', 'green', '<p>A plain-English explanation for the introduction of the chapter.</p>', ['spacing effect']],
      ['Familiarity, however, is not the same as being able to recall something when it is needed.', 'pink', '<p>The same point as the testing effect, put simply. Worth quoting to students.</p>', ['students']],
    ]) {
      // The page is drawn again with each new highlight: wait for it.
      let picked = ''
      for (let t = 0; t < 20 && picked !== 'ok'; t++) {
        picked = await c.evaluate(`window.__selectInPage(${J(phrase)})`)
        if (picked !== 'ok') await sleep(500)
      }
      if (picked !== 'ok') throw new Error(`“${phrase.slice(0, 40)}…” was not found in the web page: ${picked}`)
      await c.evaluate(`${F}.ui.useUi.setState({ color: ${J(color)} })`)
      const before = await count(pageId)
      await c.evaluate(`${F}.viewerBus.get().applySelection('highlightNote')`)
      await c.until('the note on the page', async () => (await count(pageId)) > before, 15000)
      await sleep(1500)
      await describe(pageId, comment, tags)
    }

    // A website, captured as a PDF with its address and the date on every page.
    const captured = await c.evaluate(`${F}.actions.addWebsite(${J(WEBSITE)}, 'FreedomResearchNotes', true, ${J(web)})`)
    if (!captured) console.log(`warning: ${WEBSITE} could not be captured, so the sample has no captured website`)

    // Note pages: a draft that quotes the sources, and notes of a meeting.
    for (const [name, html] of [
      ['Literature review draft', DRAFT],
      ['Meeting notes', MEETING],
    ]) {
      await c.evaluate(`(async () => {
        await ${F}.actions.newNotePage(${J(writing)})
        const m = ${F}.store.getProject().manifest
        const page = m.items[m.items.length - 1]
        ${F}.ui.useUi.setState({ renaming: null })
        await ${F}.actions.renameItem(page.id, ${J(name)})
        ${F}.store.editNotes(page.id, (d) => ({ ...d, page: ${J(html)} }))
      })()`)
    }

    // The sample opens on the first paper; save and close.
    await c.evaluate(`${F}.actions.selectItem(${J(made[0].id)})`)
    await sleep(1500)
    await c.evaluate(`${F}.store.saveNow()`)
    const summary = await c.evaluate(`(() => {
      const p = ${F}.store.getProject()
      return p.manifest.items.filter((i) => i.type !== 'folder').map((i) => ({
        name: i.name.slice(0, 44),
        type: i.type,
        notes: p.notes[i.id]?.entries.filter((e) => e.listed).length ?? 0,
        highlights: p.notes[i.id]?.entries.filter((e) => e.highlight).length ?? 0,
        pictures: p.notes[i.id]?.entries.filter((e) => e.screenshot).length ?? 0,
      }))
    })()`)
    console.table(summary)
    const firstPaper = await c.evaluate(`${F}.store.getProject().notes[${J(made[0].id)}].entries.map((e) => [e.kind, e.anchor?.pageLabel, e.anchor?.paragraph, e.anchor?.section].join(' | '))`)
    console.log(firstPaper.join('\n'))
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
