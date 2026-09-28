import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

/**
 * pdf.js reads a few folders of its own at run time: character maps for CJK
 * text, the standard fonts for PDFs that do not embed theirs, and the
 * WebAssembly image decoders for JPEG 2000 and JBIG2 scans. They are served
 * from /pdfjs/ during development and copied beside the build for the app.
 */
function pdfjsAssets(): Plugin {
  const src = path.resolve('node_modules/pdfjs-dist')
  const folders = ['cmaps', 'standard_fonts', 'wasm', 'iccs']
  let outDir = 'dist'
  return {
    name: 'pdfjs-assets',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '/').split('?')[0])
        const file = path.normalize(path.join(src, rel))
        if (!file.startsWith(src + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return next()
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        fs.createReadStream(file).pipe(res)
      })
    },
    closeBundle() {
      for (const folder of folders) {
        fs.cpSync(path.join(src, folder), path.join(outDir, 'pdfjs', folder), { recursive: true })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsAssets()],
  server: { port: 5174, open: false },
  build: { chunkSizeWarningLimit: 4000 },
})
