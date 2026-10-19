import { prepareUploadImage, ImagePreparationError } from '../src/prepare-upload-image.js'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function fixture(path, name = path, type = '') {
  const response = await fetch(`/fixtures/${path}`)
  assert(response.ok, `Missing fixture ${path}`)
  return new File([await response.blob()], name, { type, lastModified: 1 })
}

async function hash(blob) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function inspect(blob) {
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    try {
      const context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const sample = (x, y) => Array.from(context.getImageData(x, y, 1, 1).data)
      return { width: bitmap.width, height: bitmap.height, topLeft: sample(10, 10), topRight: sample(bitmap.width - 10, 10), center: sample(Math.floor(bitmap.width / 2), Math.floor(bitmap.height / 2)), bottomLeft: sample(10, bitmap.height - 10) }
    } finally {
      canvas.width = canvas.height = 1
    }
  } finally {
    bitmap.close()
  }
}

async function details(blob) {
  return { name: blob.name, bytes: blob.size, type: blob.type, signature: Array.from(new Uint8Array(await blob.slice(0, 8).arrayBuffer())).map((b) => b.toString(16).padStart(2, '0')).join(''), sha256: await hash(blob) }
}

function displayImage(file, label) {
  const figure = document.createElement('figure')
  const caption = document.createElement('figcaption')
  caption.textContent = label
  const image = document.createElement('img')
  const url = URL.createObjectURL(file)
  image.onload = image.onerror = () => URL.revokeObjectURL(url)
  image.src = url
  figure.append(caption, image)
  document.querySelector('#images').append(figure)
}

export async function runImagePreparationTests() {
  const results = []
  const record = async (id, source, verify, decode = true) => {
    const before = await details(source)
    const output = await prepareUploadImage(source)
    const after = { ...await details(output), ...(decode ? await inspect(output) : {}) }
    await verify(output, before, after)
    assert(await hash(source) === before.sha256, `${id}: selected bytes changed`)
    results.push({ id, input: before, output: after, pass: true })
    if (decode) displayImage(output, id)
    return output
  }

  const jpeg = await fixture('large-oriented.jpg', 'SCAN.JPEG', 'application/octet-stream')
  const jpegBefore = await inspect(jpeg)
  const compressedJpeg = await record('large-jpeg-orientation', jpeg, (out, before, after) => {
    assert(after.bytes < before.bytes, 'JPEG did not shrink')
    assert(after.type === 'image/jpeg' && after.signature.startsWith('ffd8ff'), 'JPEG encoding disagreement')
    assert(after.width < after.height && after.height <= 2560, 'EXIF portrait orientation or target lost')
    assert(Math.abs(after.width / after.height - jpegBefore.width / jpegBefore.height) < 0.002, 'JPEG aspect ratio changed')
    // EXIF 6 rotates the source top-left red marker to displayed top-right.
    assert(after.topRight[0] > 230 && after.topRight[1] < 25 && after.topRight[2] < 25, 'EXIF red marker did not rotate to top-right')
  })
  const png = await fixture('large-alpha.png', 'SCREEN.PNG')
  const compressedPng = await record('large-png-alpha', png, (out, before, after) => {
    assert(after.bytes < before.bytes, 'PNG did not shrink')
    assert(after.type === 'image/png' && after.signature === '89504e470d0a1a0a', 'PNG encoding disagreement')
    assert(after.width <= 2560 && Math.abs(after.width / after.height - 1.6) < 0.002, 'PNG aspect ratio changed')
    assert(after.bottomLeft[3] === 0, 'PNG transparency lost')
  })
  for (const path of ['tiny.jpg', 'tiny.png']) {
    await record(`no-saving-${path}`, await fixture(path), (out, before, after) => {
      assert(before.sha256 === after.sha256 && before.bytes === after.bytes, 'No-saving source was replaced')
      assert(after.width === 1 && after.height === 1, 'Small image was upscaled')
    })
  }
  for (const type of ['', 'application/octet-stream', 'image/heic']) {
    await record(`primary-second-${type || 'empty'}`, await fixture('primary-second.heic', 'PRIMARY.HEIC', type), (out, before, after) => {
      assert(out.name === 'PRIMARY.jpg' && out.type === 'image/jpeg' && after.signature.startsWith('ffd8ff'), 'HEIC canonical output disagreement')
      assert(after.width === 320 && after.height === 640 && after.center[1] > after.center[0] * 2, 'Did not select green portrait primary (item 2)')
    })
  }
  await record('large-heic', await fixture('large.heic', 'LARGE.HEIF'), (out, before, after) => {
    assert(out.name === 'LARGE.jpg' && out.type === 'image/jpeg' && after.signature.startsWith('ffd8ff'), 'Large HEIF canonical output disagreement')
    assert(after.bytes < before.bytes && after.width <= 2560, 'Large HEIF was not compressed')
    assert(Math.abs(after.width / after.height - 1.6) < 0.002, 'Large HEIF aspect ratio changed')
  })
  await record('rotated-heif', await fixture('rotated.heif', 'PORTRAIT.HEIF', 'application/octet-stream'), (out, before, after) => {
    assert(out.name === 'PORTRAIT.jpg' && out.type === 'image/jpeg', 'HEIF canonical output disagreement')
    assert(after.width === 320 && after.height === 640 && after.center[0] > 240, 'HEIF portrait orientation lost')
    assert(after.topRight[2] > 230 && after.topRight[0] < 25, 'HEIF clockwise blue marker orientation lost')
  })
  await record('stale-heic-jpeg', new File([compressedJpeg], 'already.HEIC'), (out) => {
    assert(out.name === 'already.jpg' && out.type === 'image/jpeg', 'Stale HEIC JPEG not normalized')
  })
  for (const path of ['unchanged.gif', 'unchanged.webp', 'unchanged.pdf']) {
    const source = await fixture(path)
    await record(`unchanged-${path}`, source, (out, before, after) => {
      assert(out === source && before.sha256 === after.sha256, 'Nonconverted attachment changed')
    }, false)
  }
  const bmp = new File(['BM-not-an-allowed-attachment'], 'disallowed.bmp', { type: 'image/bmp' })
  await record('bmp-not-converted', bmp, (out) => assert(out === bmp, 'BMP accidentally enabled by compression'), false)

  const selection = document.querySelector('input[type=file]')
  const selected = new DataTransfer()
  selected.items.add(jpeg)
  selection.files = selected.files
  for (const path of ['corrupt.heic', 'unsupported.avif']) {
    const source = await fixture(path, 'broken.HEIF')
    let error
    try { await prepareUploadImage(source) } catch (cause) { error = cause }
    assert(error instanceof ImagePreparationError && error.filename === source.name && error.message.includes(source.name), `${path}: missing named error`)
    assert(selection.files.length === 1 && selection.files[0] === jpeg, 'Selected FileList changed')
    results.push({ id: `reject-${path}`, pass: true, name: error.name, message: error.message, cause: String(error.cause) })
  }
  for (const [name, original] of [['corrupt.jpg', jpeg], ['corrupt.png', png]]) {
    const broken = new File([original.slice(0, 20)], name)
    let error
    try { await prepareUploadImage(broken) } catch (cause) { error = cause }
    assert(error instanceof ImagePreparationError && error.filename === name, 'Corrupt eligible image lacks named error')
    results.push({ id: `reject-${name}`, pass: true, message: error.message })
  }

  // Fault injection only for output validation: still invokes the real browser
  // encoder, but asks it for WebP instead of JPEG. No fake decoder/encoder blobs.
  const convert = OffscreenCanvas.prototype.convertToBlob
  try {
    OffscreenCanvas.prototype.convertToBlob = function(options) { return convert.call(this, { ...options, type: 'image/webp' }) }
    let error
    try { await prepareUploadImage(await fixture('tiny.jpg')) } catch (cause) { error = cause }
    assert(error instanceof ImagePreparationError && error.cause.message.includes('Unexpected encoder'), 'Wrong encoder output was accepted')
    results.push({ id: 'reject-output-type-mismatch', pass: true, message: error.message })
  } finally {
    OffscreenCanvas.prototype.convertToBlob = convert
  }

  // Save readable full-resolution outputs without base64 serialization.
  await fetch('/evidence/jpeg.jpg', { method: 'POST', body: compressedJpeg })
  await fetch('/evidence/png.png', { method: 'POST', body: compressedPng })
  return { browser: navigator.userAgent, cases: results.length, results }
}

window.runImagePreparationTests = async () => {
  try {
    const result = await runImagePreparationTests()
    document.querySelector('#result').textContent = JSON.stringify(result, null, 2)
    await fetch('/evidence/results.json', { method: 'POST', body: JSON.stringify(result, null, 2) })
    return result
  } catch (error) {
    document.querySelector('#result').textContent = `${error.stack}\nCause: ${error.cause?.stack}`
    throw error
  }
}
