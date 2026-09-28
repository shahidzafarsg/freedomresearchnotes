/**
 * Website references.
 *
 * A web page changes, moves or disappears, so a reference to one is only as
 * good as a record of what it said on the day it was read. When a website is
 * added, the page is loaded in a hidden window and printed to a PDF, with the
 * address at the top of every page and the date and time of the capture at the
 * bottom. The PDF is kept in the project's web folder and read, highlighted and
 * quoted like any other paper.
 */
const { BrowserWindow, session } = require('electron')
const fsp = require('node:fs/promises')
const path = require('node:path')
const project = require('./project.cjs')

const CAPTURE_TIMEOUT_MS = 60_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** A plain Chrome user agent: some sites refuse pages to anything that names Electron. */
function browserUserAgent() {
  const chrome = process.versions.chrome
  const platform =
    process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'Windows NT 10.0; Win64; x64'
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
}

function normaliseUrl(raw) {
  let text = String(raw ?? '').trim()
  if (!text) throw new Error('Enter the address of the website.')
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`
  let url
  try {
    url = new URL(text)
  } catch {
    throw new Error('That does not look like a web address.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only http and https addresses can be captured.')
  return url.toString()
}

async function loadPage(win, url) {
  let failed = null
  win.webContents.on('did-fail-load', (_e, code, description, validatedURL, isMainFrame) => {
    // -3 is an aborted load, which a redirect or a page's own navigation causes.
    if (isMainFrame && code !== -3) failed = `${description || 'The page could not be loaded'} (${validatedURL})`
  })
  try {
    await win.loadURL(url, { userAgent: browserUserAgent() })
  } catch (err) {
    if (!/ERR_ABORTED/.test(String(err && err.message))) throw err
  }
  if (failed) throw new Error(failed)
}

/** Scrolls through the page so pictures that load on scrolling are in the capture. */
async function settle(win) {
  await sleep(1200)
  await win.webContents
    .executeJavaScript(
      `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const height = () => Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement.scrollHeight)
        for (let y = 0, n = 0; y < height() && n < 60; y += innerHeight * 0.85, n++) {
          window.scrollTo(0, y)
          await wait(120)
        }
        window.scrollTo(0, 0)
        await wait(300)
        return true
      })()`,
      true,
    )
    .catch(() => {})
  await sleep(600)
}

/**
 * Captures `rawUrl` as a PDF into the project's web folder.
 * Resolves to `{ file, title, url, accessed, size, sha1 }`.
 */
async function captureWebsite(rawUrl) {
  const url = normaliseUrl(rawUrl)
  const accessed = new Date()
  const part = session.fromPartition('capture')
  // A capture never downloads anything or asks for anything.
  part.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  part.removeAllListeners('will-download')
  part.on('will-download', (event) => event.preventDefault())

  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: { session: part, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  })
  win.webContents.setAudioMuted(true)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const work = async () => {
    await loadPage(win, url)
    await settle(win)
    const title = (win.webContents.getTitle() || '').trim()
    const finalUrl = win.webContents.getURL() || url
    // Journal and news sites describe themselves for reference managers.
    const details = await win.webContents
      .executeJavaScript(
        `(() => {
          const one = (n) => { const el = document.querySelector('meta[name="' + n + '" i], meta[property="' + n + '" i]'); return el ? (el.getAttribute('content') || '').trim() : '' }
          const all = (n) => Array.from(document.querySelectorAll('meta[name="' + n + '" i]')).map((m) => (m.getAttribute('content') || '').trim()).filter(Boolean)
          return {
            title: one('citation_title') || one('og:title'),
            authors: all('citation_author'),
            author: one('author'),
            date: one('citation_publication_date') || one('citation_date') || one('article:published_time') || one('dc.date'),
            journal: one('citation_journal_title'),
            site: one('og:site_name'),
            doi: one('citation_doi'),
            publisher: one('citation_publisher'),
          }
        })()`,
        true,
      )
      .catch(() => ({}))
    const stamp = accessed.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })
    const small = 'font-family: Arial, sans-serif; font-size: 7px; color: #555; width: 100%; padding: 0 10mm;'
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      displayHeaderFooter: true,
      headerTemplate: `<div style="${small} white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(finalUrl)}</div>`,
      footerTemplate: `<div style="${small} display: flex; justify-content: space-between;"><span>Captured by FreedomResearchNotes on ${escapeHtml(stamp)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      margins: { top: 0.5, bottom: 0.5, left: 0.4, right: 0.4 },
    })
    return { pdf, title, finalUrl, details }
  }

  let timer
  try {
    const { pdf, title, finalUrl, details } = await Promise.race([
      work(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('The website took too long to load.')), CAPTURE_TIMEOUT_MS)
      }),
    ])
    const host = new URL(finalUrl).hostname.replace(/^www\./, '')
    const day = accessed.toISOString().slice(0, 10)
    const name = project.safeName(`${title || host} (captured ${day})`, host)
    const { root } = project.currentProject() ?? {}
    if (!root) throw new Error('No project is open.')
    const target = project.uniquePath(path.join(root, 'web'), name, '.pdf')
    await project.writeAtomic(target, pdf)
    return {
      file: project.toRel(target),
      name: path.basename(target, '.pdf'),
      title: title || host,
      url: finalUrl,
      accessed: accessed.toISOString(),
      size: pdf.length,
      sha1: await project.hashFile(target),
      details,
    }
  } finally {
    clearTimeout(timer)
    if (!win.isDestroyed()) win.destroy()
  }
}

function wireCapture(ipcMain) {
  project.handle(ipcMain, 'web:capture', async (_e, url) => captureWebsite(url))
  project.handle(ipcMain, 'web:normalise', async (_e, url) => normaliseUrl(url))
}

module.exports = { wireCapture, captureWebsite }
