/**
 * A small client for the Chrome DevTools Protocol, for the scripts that drive
 * the app: the smoke test and the sample project. The app is started with
 * --remote-debugging-port and these helpers talk to its window.
 */
import fs from 'node:fs'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Connects to the app's window on `port`, waiting up to a minute for it to appear. */
export async function connect(port, match = (t) => t.type === 'page' && /^(app|http):/.test(t.url)) {
  let target = null
  for (let i = 0; i < 120 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      target = list.find(match)
    } catch {
      /* not listening yet */
    }
    if (!target) await sleep(500)
  }
  if (!target) throw new Error('the application window never appeared')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  let nextId = 0
  const waiting = new Map()
  const errors = []
  const logs = []
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data)
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id)
      waiting.delete(msg.id)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      waiting.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })

  /** Runs an expression in the page and returns its value (promises are awaited). */
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const screenshot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
  }
  const until = async (what, test, ms = 30000) => {
    for (let t = 0; t < ms; t += 250) {
      if (await test().catch(() => false)) return
      await sleep(250)
    }
    throw new Error(`timed out waiting for ${what}`)
  }
  /** A key press, with Ctrl (Cmd on a Mac) when `mod` is set. */
  const key = async (keyName, { mod = false, shift = false, alt = false, code, vk } = {}) => {
    const modifiers = (alt ? 1 : 0) | (mod ? (process.platform === 'darwin' ? 4 : 2) : 0) | (shift ? 8 : 0)
    const base = { modifiers, key: keyName, code: code ?? (keyName.length === 1 ? `Key${keyName.toUpperCase()}` : keyName), windowsVirtualKeyCode: vk ?? (keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : 0) }
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }
  const mouse = async (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra })
  const click = async (x, y, clickCount = 1) => {
    await mouse('mouseMoved', x, y, { button: 'none' })
    await mouse('mousePressed', x, y, { clickCount })
    await mouse('mouseReleased', x, y, { clickCount })
  }
  return { ws, send, evaluate, screenshot, until, key, click, mouse, errors, logs, close: () => ws.close() }
}

/** Selects a phrase in the text layer of a page, as a reader would with the mouse. */
export const SELECT_PHRASE = `window.__selectPhrase = (pageNo, phrase) => {
  const layer = document.querySelector('.page[data-page-number="' + pageNo + '"] .textLayer')
  if (!layer) return 'no text layer'
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
  const chars = []
  let parent = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (chars.length && node.parentNode !== parent) chars.push({ c: ' ' })
    for (let i = 0; i < node.data.length; i++) chars.push({ c: node.data[i], node, i })
    parent = node.parentNode
  }
  const norm = []
  const map = []
  chars.forEach((ch, k) => {
    const c = /\\s/.test(ch.c) ? ' ' : ch.c
    if (c === ' ' && norm[norm.length - 1] === ' ') return
    norm.push(c)
    map.push(k)
  })
  const needle = phrase.replace(/\\s+/g, ' ')
  const at = norm.join('').indexOf(needle)
  if (at < 0) return 'not found'
  let a = map[at]
  let b = map[at + needle.length - 1]
  while (a < b && !chars[a].node) a++
  while (b > a && !chars[b].node) b--
  const range = document.createRange()
  range.setStart(chars[a].node, chars[a].i)
  range.setEnd(chars[b].node, chars[b].i + 1)
  const sel = document.getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
  return 'ok'
}`
