/**
 * Renders public/favicon.svg into build/icon.png at 1024x1024 for
 * electron-builder, which derives the application's icons from it, and into
 * build/frnotes.ico and build/frnotes.icns for the .frnotes project file, which
 * the Windows installer and the Mac app need in their own formats.
 *
 * Electron is the rasteriser: it is already a dependency and it uses the same
 * renderer as the app, so the icon is pixel-for-pixel the mark users see in the
 * browser tab. Run with `npm run icon`.
 */
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const SIZE = 1024
const root = path.join(__dirname, '..')
const out = path.join(root, 'build', 'icon.png')

const svg = fs.readFileSync(path.join(root, 'public', 'favicon.svg'), 'utf8')
const html =
  '<!doctype html><meta charset="utf-8">' +
  `<style>html,body{margin:0;padding:0;background:transparent}
   svg{display:block;width:${SIZE}px;height:${SIZE}px}</style>` +
  svg

// Offscreen rendering needs the GPU out of the way to paint reliably headless.
app.disableHardwareAcceleration()
// Without this the icon comes out at the host display's scale factor (1536px
// on a 150% screen) instead of the SIZE asked for.
app.commandLine.appendSwitch('force-device-scale-factor', '1')

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true },
  })

  let done = false
  win.webContents.on('paint', (_event, _dirty, image) => {
    if (done || image.isEmpty()) return
    // The first paints can land before the SVG has drawn. A pixel well inside
    // the tile has to be solid before the frame counts: file size is no test,
    // since a blank frame this large still compresses to several kilobytes.
    const { width: w, height: h } = image.getSize()
    const bitmap = image.toBitmap()
    const at = (x, y) => (Math.round(y * h) * w + Math.round(x * w)) * 4
    const alpha = bitmap[at(0.3, 0.3) + 3]
    if (alpha < 200) return
    const png = image.toPNG()
    done = true
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, png)
    const { width, height } = image.getSize()
    console.log(`wrote ${out} — ${width}x${height}, ${png.length} bytes`)
    const sized = (n) => (n === SIZE ? image : image.resize({ width: n, height: n, quality: 'best' }))
    // Named apart from the app icon: a Mac bundle holds both, as icon.icns and frnotes.icns.
    writeIco(sized, path.join(path.dirname(out), 'frnotes.ico'))
    writeIcns(sized, path.join(path.dirname(out), 'frnotes.icns'))
    app.exit(0)
  })

  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))

  setTimeout(() => {
    if (!done) {
      console.error('icon render timed out')
      app.exit(1)
    }
  }, 15000)
})

/**
 * A Windows .ico: 256 as PNG, the smaller sizes as 32-bit bitmaps, which is
 * what every part of Windows (and the NSIS installer) reads without fuss.
 */
function writeIco(sized, file) {
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const images = sizes.map((n) => {
    const img = sized(n)
    if (n === 256) return img.toPNG()
    // BITMAPINFOHEADER, then the pixels bottom-up in BGRA, then the AND mask.
    const bgra = img.toBitmap()
    const header = Buffer.alloc(40)
    header.writeUInt32LE(40, 0)
    header.writeInt32LE(n, 4)
    header.writeInt32LE(n * 2, 8)
    header.writeUInt16LE(1, 12)
    header.writeUInt16LE(32, 14)
    header.writeUInt32LE(n * n * 4, 20)
    const pixels = Buffer.alloc(n * n * 4)
    for (let y = 0; y < n; y++) bgra.copy(pixels, (n - 1 - y) * n * 4, y * n * 4, (y + 1) * n * 4)
    if (process.platform !== 'win32') {
      // toBitmap() is RGBA outside Windows.
      for (let i = 0; i < pixels.length; i += 4) [pixels[i], pixels[i + 2]] = [pixels[i + 2], pixels[i]]
    }
    const maskRow = Math.ceil(n / 32) * 4
    return Buffer.concat([header, pixels, Buffer.alloc(maskRow * n)])
  })
  const dir = Buffer.alloc(6 + 16 * sizes.length)
  dir.writeUInt16LE(0, 0)
  dir.writeUInt16LE(1, 2)
  dir.writeUInt16LE(sizes.length, 4)
  let offset = dir.length
  sizes.forEach((n, i) => {
    const e = 6 + 16 * i
    dir.writeUInt8(n === 256 ? 0 : n, e)
    dir.writeUInt8(n === 256 ? 0 : n, e + 1)
    dir.writeUInt16LE(1, e + 4)
    dir.writeUInt16LE(32, e + 6)
    dir.writeUInt32LE(images[i].length, e + 8)
    dir.writeUInt32LE(offset, e + 12)
    offset += images[i].length
  })
  fs.writeFileSync(file, Buffer.concat([dir, ...images]))
  console.log(`wrote ${file} — ${sizes.join(', ')}`)
}

/** A macOS .icns, every entry a PNG, as macOS has read them since 10.7. */
function writeIcns(sized, file) {
  const entries = [
    ['icp4', 16],
    ['icp5', 32],
    ['ic11', 32],
    ['ic12', 64],
    ['ic07', 128],
    ['ic13', 256],
    ['ic08', 256],
    ['ic14', 512],
    ['ic09', 512],
    ['ic10', 1024],
  ].map(([type, n]) => {
    const png = sized(n).toPNG()
    const head = Buffer.alloc(8)
    head.write(type, 0, 'ascii')
    head.writeUInt32BE(png.length + 8, 4)
    return Buffer.concat([head, png])
  })
  const body = Buffer.concat(entries)
  const head = Buffer.alloc(8)
  head.write('icns', 0, 'ascii')
  head.writeUInt32BE(body.length + 8, 4)
  fs.writeFileSync(file, Buffer.concat([head, body]))
  console.log(`wrote ${file} — ${entries.length} entries`)
}
