const assert = (value, message) => { if (!value) throw new Error(message) }
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const state = () => fetch('/state').then((response) => response.json())
async function until(check) {
  for (let i = 0; i < 600; i++) { if (await check()) return; await pause(50) }
  throw new Error('Timed out waiting for form lifecycle')
}
async function fixture(path, name = path, type = '') {
  return new File([await (await fetch(`/fixtures/${path}`)).blob()], name, { type })
}
function select(input, files) {
  const transfer = new DataTransfer()
  files.forEach((file) => transfer.items.add(file))
  input.files = transfer.files
}
function submit(form) {
  return !form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
}
async function configure(options = {}) {
  await fetch('/configure', { method: 'POST', body: JSON.stringify(options) })
}
async function complete(form) {
  const before = (await state()).finals.length
  assert(submit(form), 'Upload submit was not intercepted')
  await until(async () => (await state()).finals.length === before + 1)
  return state()
}
window.runFormLifecycleTests = async () => {
  const results = []
  const form = document.querySelector('#upload')
  const inputs = form.querySelectorAll('input[type=file]')
  const jpeg = await fixture('large-oriented.jpg', 'SCAN.JPEG', 'application/octet-stream')
  const heic = await fixture('primary-second.heic', 'PRIMARY.HEIC')
  const pdf = await fixture('unchanged.pdf', 'paper.pdf', 'application/pdf')
  const png = await fixture('large-alpha.png', 'SCREEN.PNG')
  select(inputs[0], [jpeg, heic, pdf])
  select(inputs[1], [png])
  select(inputs[2], [pdf]) // duplicate field name must append, not overwrite
  await configure({ delay: 100 })

  // Delay the real preparation's signature read, not its encoder or output.
  const slice = File.prototype.slice
  let delayed = false
  const preparationReads = new Map([[jpeg, 0], [heic, 0], [pdf, 0], [png, 0]])
  File.prototype.slice = function(...args) {
    const blob = slice.apply(this, args)
    if (args[0] === 0 && args[1] === 16 && preparationReads.has(this)) preparationReads.set(this, preparationReads.get(this) + 1)
    if (!delayed && this.name === jpeg.name && args[1] === 16) {
      delayed = true
      const arrayBuffer = blob.arrayBuffer.bind(blob)
      blob.arrayBuffer = async () => { await pause(2000); return arrayBuffer() }
    }
    return blob
  }
  try {
    assert(submit(form), 'First event not prevented')
    assert(form.classList.contains('r2-uploading'), 'Busy not synchronous')
    assert(submit(form) && submit(form), 'Repeated submit/Enter event not prevented')
    form.requestSubmit() // native requestSubmit uses the same busy guard
    await pause(100)
    const pending = await state()
    assert(pending.presigns.length === 0 && pending.finals.length === 0, 'Presign/final escaped preparation')
    await until(async () => (await state()).finals.length === 1)
  } finally { File.prototype.slice = slice }
  const mixed = await state()
  mixed.preparationSignatureReads = [...preparationReads.values()]
  assert(mixed.preparationSignatureReads.join() === '1,1,2,1', `Preparation repeated or skipped a selection: ${mixed.preparationSignatureReads}`)
  assert(mixed.presigns.length === 5 && mixed.uploads.length === 5 && mixed.finals.length === 1, 'Duplicate active sequence or missing upload')
  assert(new Set(mixed.presigns.map((item) => item.body.sub_rand)).size === 1, 'Multiple submission groups')
  assert(mixed.presigns.map((item) => item.body.filename).join() === 'SCAN.JPEG,PRIMARY.jpg,paper.pdf,SCREEN.PNG,paper.pdf', 'Selection order/converted names changed')
  const attachments = JSON.parse(mixed.finals[0].fields._attachments)
  assert(attachments.photos.join() === [0, 1, 2, 4].map((i) => mixed.presigns[i].key).join(), 'Duplicate field mapping/order lost')
  assert(attachments.screen[0] === mixed.presigns[3].key, 'Second field mapping lost')
  assert(mixed.finals[0].files.length === 0 && mixed.finals[0].fields.message === 'synthetic text', 'Final POST includes file parts or loses text')
  for (let i = 0; i < mixed.uploads.length; i++) {
    const upload = mixed.uploads[i], policy = mixed.presigns[i]
    assert(upload.name === policy.body.filename && upload.type === policy.body.content_type, 'Policy/body file mismatch')
    assert(upload.fields.policy === 'controlled-policy' && upload.fields['x-amz-meta-test'] === 'preserved' && upload.fields.key === policy.key, 'Policy fields not preserved')
    if (i < 2) assert(upload.signature.startsWith('ffd8ff'), 'Actual JPEG bytes missing')
    if (i === 3) assert(upload.signature.startsWith('89504e470d0a1a0a'), 'Actual PNG bytes missing')
    if (i === 2 || i === 4) assert(upload.bytes === pdf.size && upload.signature.startsWith('25504446'), 'PDF changed')
    if (i > 0) assert(policy.at >= mixed.uploads[i - 1].at, 'Files processed concurrently')
  }
  assert(mixed.uploads[0].bytes < jpeg.size && mixed.uploads[3].bytes < png.size, 'Actual large-image compression missing')
  const primary = await createImageBitmap(await (await fetch('/uploaded/1')).blob())
  assert(primary.width === 320 && primary.height === 640, 'Primary still lost in production bundle')
  primary.close()
  results.push({ id: 'mixed-order-keys-only-delayed-duplicate', pass: true, evidence: mixed })

  // Reloading the iframe does not reset the page-owned form handler; after a
  // successful native POST the page normally navigates, so use fresh forms here.
  for (const failure of ['preparation', 'presign', 'storage', 'network']) {
    const test = document.querySelector(`#${failure}`)
    const input = test.querySelector('input[type=file]')
    const broken = await fixture('corrupt.heic', 'broken.HEIC')
    select(input, [failure === 'preparation' ? broken : pdf])
    await configure({ fail: failure })
    assert(submit(test), `${failure}: submit not intercepted`)
    await until(() => !test.classList.contains('r2-uploading'))
    const failed = await state()
    assert(failed.finals.length === 0, `${failure}: submitted after failure`)
    assert(!input.disabled && !test.querySelector('button').disabled && test.querySelector('[data-original-disabled]').disabled, `${failure}: original controls not restored`)
    const error = test.querySelector('[data-r2-uploads-error]')
    assert(!error.hidden && error.textContent.includes(failure === 'preparation' ? broken.name : pdf.name), `${failure}: no named-file error`)
    const message = error.textContent
    select(input, [pdf])
    await configure()
    const corrected = await complete(test)
    assert(corrected.finals.length === 1 && corrected.uploads.length === 1 && error.hidden, `${failure}: corrected submission failed`)
    results.push({ id: `${failure}-recovery`, pass: true, error: message, failed, corrected })
  }
  await configure()
  const custom = document.querySelector('#custom')
  select(custom.querySelector('input[type=file]'), [heic])
  const customResult = await complete(custom)
  assert(customResult.presigns[0].path === '/custom-presign', 'Custom URL ignored')
  results.push({ id: 'custom-presign', pass: true, evidence: customResult })
  await configure()
  document.querySelector('#plain button').click()
  await until(async () => (await state()).finals.length === 1)
  document.querySelector('#unrelated button').click()
  await until(async () => (await state()).finals.length === 2)
  const plain = await state()
  assert(plain.presigns.length === 0 && plain.uploads.length === 0 && plain.finals.every((item) => item.fields.message === 'synthetic text'), 'Plain/unrelated behavior changed')
  results.push({ id: 'text-only-unrelated', pass: true, evidence: plain })
  await pause(100)
  const result = { browser: navigator.userAgent, mode: new URL(location).searchParams.get('mode'), shape: new URL(location).searchParams.get('shape'), results, workers: window.workerEvidence, csp: window.cspEvidence, resources: performance.getEntriesByType('resource').map((item) => item.name), canvases: window.canvasEvidence.map((canvas) => [canvas.width, canvas.height]) }
  result.preparationResources = window.preparationResources
  result.longTasks = window.longTasks
  if (result.mode === 'worker') {
    assert(result.workers.some((item) => item.complete), 'Worker did not return an actual encoded file')
    assert(result.workers.every((item) => item.libURL === 'https://cdn.jsdelivr.net/npm/browser-image-compression@2.0.2/dist/browser-image-compression.js' && item.terminated), 'Worker pin/termination mismatch')
  } else if (result.mode === 'main') assert(result.workers.length === 0, 'Forced main-thread path created worker')
  assert(result.csp.every((entry) => result.mode === 'blocked' && entry.directive === 'worker-src' && entry.blocked === 'blob'), 'Unexpected CSP violation')
  // Decoder clears to 1x1, compressor clears to 0x0. Its 1x2 orientation
  // capability probe is tiny and becomes collectible; no full-size canvas
  // may survive. The harness alone retains these references for inspection.
  assert(result.canvases.every(([width, height]) => width * height <= 2), 'Full-size decoder/main-thread canvas not released')
  assert(result.preparationResources.every((entry) => entry.canvases.every(([width, height]) => width * height <= 2)), 'Full-size canvas remained at presign/next-file boundary')
  document.querySelector('#result').textContent = JSON.stringify(result, null, 2)
  await fetch('/evidence', { method: 'POST', body: JSON.stringify(result, null, 2) })
  return result
}
