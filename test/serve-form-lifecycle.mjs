import { build } from 'esbuild'
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const root = new URL('../', import.meta.url)
const evidence = new URL('../.test-results/form-lifecycle/', import.meta.url)
const { version } = JSON.parse(await readFile(new URL('package.json', root)))
const scriptPath = `/npm/@r2ware/sdk@${version}/dist/r2ware.min.js`
const bundled = await build({ absWorkingDir: fileURLToPath(root), entryPoints: ['dist/r2ware.min.js'], bundle: true, minify: true, write: false, format: 'esm', target: 'es2019' })
await mkdir(evidence, { recursive: true })
let records, options, saved
function reset(config = {}) { records = { presigns: [], uploads: [], finals: [] }; options = config; saved = [] }
reset()
const instrument = `window.workerEvidence=[];window.cspEvidence=[];window.canvasEvidence=[];
document.addEventListener('securitypolicyviolation',e=>window.cspEvidence.push({directive:e.violatedDirective,blocked:e.blockedURI,source:e.sourceFile,line:e.lineNumber,column:e.columnNumber}));
const create=document.createElement.bind(document);document.createElement=function(name,...args){const node=create(name,...args);if(name==='canvas')window.canvasEvidence.push(node);return node};
window.preparationResources=[];window.longTasks=[];
new PerformanceObserver(list=>window.longTasks.push(...list.getEntries().map(entry=>({start:entry.startTime,duration:entry.duration})))).observe({type:'longtask',buffered:true});
const send=window.fetch.bind(window);window.fetch=function(url,...args){if(String(url).includes('presign'))window.preparationResources.push({url:String(url),at:performance.now(),canvases:window.canvasEvidence.map(canvas=>[canvas.width,canvas.height])});return send(url,...args)};
const mode=new URL(location).searchParams.get('mode');
if(mode==='main'){window.Worker=undefined;window.OffscreenCanvas=undefined}else{
const NativeWorker=window.Worker;window.Worker=class extends NativeWorker{constructor(...args){super(...args);this.evidence={};window.workerEvidence.push(this.evidence);this.addEventListener('message',e=>{if(e.data.file)this.evidence.complete={bytes:e.data.file.size,type:e.data.file.type};if(e.data.error)this.evidence.error=e.data.error})}postMessage(message,...args){this.evidence.libURL=message.imageCompressionLibUrl;this.evidence.name=message.file.name;return super.postMessage(message,...args)}terminate(){this.evidence.terminated=true;return super.terminate()}}}
`
function form(id, attributes = 'data-r2-uploads', files = true) {
  return `<form id="${id}" ${attributes} action="/final" method="post" enctype="multipart/form-data" target="sink"><input name="message" value="synthetic text">${files ? '<input type="file" name="photos" multiple>' : ''}${id === 'upload' ? '<input type="file" name="screen" multiple><input type="file" name="photos" multiple>' : ''}<div data-r2-uploads-error hidden></div><button type="submit">Send</button><input type="submit" value="Alternate"><button type="submit" data-original-disabled disabled>Originally disabled</button></form>`
}
async function bytes(request) { const chunks = []; for await (const chunk of request) chunks.push(chunk); return Buffer.concat(chunks) }
async function multipart(request) {
  const body = await bytes(request)
  return new Request('http://localhost/', { method: 'POST', headers: { 'content-type': request.headers['content-type'] }, body }).formData()
}
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1:4172')
    const path = url.pathname
    response.setHeader('Cache-Control', 'no-store')
    if (path === '/') {
      const worker = url.searchParams.get('mode') === 'blocked' ? "'none'" : "'self' blob:"
      // Existing share chrome uses inline style attributes; script execution
      // remains strict (no inline scripts/eval) and worker policy is explicit.
      response.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; worker-src ${worker}; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'`)
      response.setHeader('Content-Type', 'text/html')
      response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>SDK production form lifecycle</title><h1>SDK production form lifecycle</h1><iframe title="Native POST receiver" name="sink"></iframe>${form('upload')}${['preparation','presign','storage','network'].map((id) => form(id)).join('')}${form('custom', 'data-r2-uploads data-r2-uploads-url="/custom-presign"')}${form('plain', 'data-r2-uploads', false)}${form('unrelated', '', false)}<pre id="result"></pre><script src="/instrument.js"></script>${url.searchParams.get('shape') === 'bundled' ? '<script type="module" src="/bundled.js"></script>' : `<script src="${scriptPath}"></script>`}<script src="/suite.js"></script></html>`)
    } else if (path === '/instrument.js') {
      response.setHeader('Content-Type', 'text/javascript'); response.end(instrument)
    } else if (path === '/suite.js') {
      response.setHeader('Content-Type', 'text/javascript'); response.end(await readFile(new URL('test/form-lifecycle.js', root)))
    } else if (path === '/bundled.js' || path === scriptPath) {
      response.setHeader('Content-Type', 'text/javascript'); response.end(path === '/bundled.js' ? bundled.outputFiles[0].contents : await readFile(new URL('dist/r2ware.min.js', root)))
    } else if (/^\/fixtures\/[\w.-]+$/.test(path)) {
      response.end(await readFile(new URL(`test${path}`, root)))
    } else if (path === '/configure') {
      reset(JSON.parse(await bytes(request))); response.end('configured')
    } else if (path === '/state') {
      response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(records))
    } else if (path === '/app/forms/presign' || path === '/custom-presign') {
      const body = JSON.parse(await bytes(request))
      const key = `${body.sub_rand}/${records.presigns.length}-${body.filename}`
      records.presigns.push({ path, body, key, at: Date.now() })
      if (options.delay) await new Promise((resolve) => setTimeout(resolve, options.delay))
      if (options.fail === 'network') { request.socket.destroy(); return }
      response.setHeader('Content-Type', 'application/json')
      if (options.fail === 'presign') { response.statusCode = 415; response.end('{}'); return }
      response.end(JSON.stringify({ url: '/storage', key, fields: { key, policy: 'controlled-policy', 'x-amz-meta-test': 'preserved' } }))
    } else if (path === '/storage') {
      const data = await multipart(request)
      const file = data.get('file')
      const content = Buffer.from(await file.arrayBuffer())
      saved.push(content)
      records.uploads.push({ fields: Object.fromEntries([...data].filter(([key]) => key !== 'file')), name: file.name, type: file.type, bytes: content.length, signature: content.subarray(0, 16).toString('hex'), sha256: createHash('sha256').update(content).digest('hex'), at: Date.now() })
      response.statusCode = options.fail === 'storage' ? 500 : 204
      response.end()
    } else if (/^\/uploaded\/\d+$/.test(path)) {
      response.end(saved[Number(path.split('/').pop())])
    } else if (path === '/final') {
      const data = await multipart(request)
      records.finals.push({ fields: Object.fromEntries([...data].filter(([, value]) => typeof value === 'string')), files: [...data].filter(([, value]) => typeof value !== 'string').map(([name, file]) => ({ name, bytes: file.size })), at: Date.now() })
      response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>Received isolated test POST</title>Received')
    } else if (path === '/evidence') {
      const content = await bytes(request), result = JSON.parse(content)
      await writeFile(new URL(`${result.shape}-${result.mode}.json`, evidence), content)
      response.end('saved')
    } else { response.statusCode = 404; response.end('Not found') }
  } catch (error) { response.statusCode = 500; response.end(error.stack) }
})
server.listen(4172, '127.0.0.1', () => console.log('Form lifecycle smoke ready: http://127.0.0.1:4172/?shape=iife&mode=worker'))
