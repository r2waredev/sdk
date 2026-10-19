import { build } from 'esbuild'
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const evidence = new URL('../.test-results/image-preparation/', import.meta.url)
const bundle = await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['test/image-preparation.js'],
  bundle: true,
  write: false,
  format: 'iife',
  target: ['es2019'],
  // Match heic-to's own browser build: these branches are Node-only.
  external: ['fs', 'path', 'crypto'],
})
await mkdir(evidence, { recursive: true })
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>SDK image preparation regression</title>
<style>body{font:16px sans-serif;margin:24px} img{max-width:800px;max-height:900px;background:repeating-conic-gradient(#ddd 0% 25%,white 0% 50%) 0/20px 20px}figure{margin:20px 0}pre{white-space:pre-wrap}</style>
<h1>SDK image preparation regression</h1><p>Real browser encoders, synthetic fixtures, no uploads. Worker delivery is task 02.</p>
<input type="file"><button onclick="runImagePreparationTests()">Run deterministic checks</button><pre id="result"></pre><div id="images"></div>
<script>window.Worker = undefined</script><script src="/suite.js"></script></html>`
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://localhost').pathname
    if (path === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end(html)
    } else if (path === '/suite.js') {
      response.setHeader('Content-Type', 'text/javascript')
      response.end(bundle.outputFiles[0].contents)
    } else if (/^\/fixtures\/[\w.-]+$/.test(path)) {
      response.end(await readFile(new URL(`test${path}`, root)))
    } else if (/^\/evidence\/(jpeg.jpg|png.png|results.json)$/.test(path) && request.method === 'POST') {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      await writeFile(new URL(path.split('/').pop(), evidence), Buffer.concat(chunks))
      response.end('saved')
    } else {
      response.statusCode = 404
      response.end('Not found')
    }
  } catch (error) {
    response.statusCode = 500
    response.end(error.stack)
  }
})
server.listen(4171, '127.0.0.1', () => console.log('Image preparation smoke ready: http://127.0.0.1:4171/'))
