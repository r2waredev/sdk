// Build the SDK into a single self-running IIFE bundle plus its CSS.
//
//   dist/r2ware.min.js      — minified IIFE, self-initializes on load
//   dist/r2ware.min.js.map  — sourcemap
//   dist/r2ware.min.css     — minified, scoped (r2-*) styles
//
// The CSS file is emitted automatically from the `import './styles.css'`
// in src/index.js. No framework runtime is bundled.
import * as esbuild from 'esbuild'
import { readFileSync } from 'node:fs'
import { cp, mkdir, writeFile } from 'node:fs/promises'

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
)

const result = await esbuild.build({
  entryPoints: ['src/index.js'],
  bundle: true,
  minify: true,
  sourcemap: true,
  metafile: true,
  format: 'iife',
  target: ['es2019'],
  // Match heic-to's browser build; libheif's Node-only branches are unreachable.
  external: ['fs', 'path', 'crypto'],
  outfile: 'dist/r2ware.min.js',
  define: {
    __SDK_VERSION__: JSON.stringify(pkg.version),
  },
  banner: {
    js: `/*! @r2ware/sdk v${pkg.version} | SDK: MIT; decoder: LGPL-3.0-or-later | Notices/source: https://cdn.jsdelivr.net/npm/@r2ware/sdk@${pkg.version}/dist/THIRD-PARTY-NOTICES.txt | https://github.com/r2waredev/sdk */`,
  },
  legalComments: 'none',
})

// Keep notices and replaceable source/build inputs with the distributed bundle.
// LGPL 4(d)(0): ship the uncombined library, preferred source and application
// build inputs; keep the exact-version source URL visible in consumer bundles.
await mkdir('dist/relink', { recursive: true })
await mkdir('.test-results', { recursive: true })
for (const path of ['src', 'licenses', 'LICENSE', 'CONTRACT.md', 'build.mjs', 'package.json', 'package-lock.json']) {
  await cp(path, `dist/relink/${path}`, { recursive: true })
}
await cp('node_modules/heic-to/src', 'dist/relink/heic-to/src', { recursive: true })
for (const path of ['esbuild.mjs', 'package.json', 'LICENSE']) {
  await cp(`node_modules/heic-to/${path}`, `dist/relink/heic-to/${path}`)
}
const notices = [
  'SDK code: MIT; image decoder is NOT MIT-only. No warranty.',
  `Exact-version source/recombination materials: https://cdn.jsdelivr.net/npm/@r2ware/sdk@${pkg.version}/dist/relink/`,
  `Instructions: https://cdn.jsdelivr.net/npm/@r2ware/sdk@${pkg.version}/dist/relink/licenses/RECOMBINE.txt`,
  'LGPL library modification and reverse engineering for debugging those modifications are permitted.',
  'Downstream application bundlers must also provide their corresponding application code and recombination instructions; see RECOMBINE.txt.',
  'browser-image-compression 2.0.2 (Donald Ching): https://github.com/Donaldcwl/browser-image-compression/tree/2.0.2',
  readFileSync('node_modules/browser-image-compression/LICENSE', 'utf8'),
  'uzip 0.20201231.0 (Photopea): https://github.com/photopea/UZIP.js',
  readFileSync('node_modules/uzip/LICENSE', 'utf8'),
  'heic-to 1.6.6 (Hopper Gee), LGPL-3.0-or-later per LICENSE (npm metadata says LGPL-3.0):',
  'https://github.com/hoppergee/heic-to/tree/4045b8d7607e326c2b479cc424c7a60519b42dae',
  readFileSync('node_modules/heic-to/LICENSE', 'utf8'),
  'libheif 1.23.6 (Dirk Farin and contributors), libde265 1.0.16 (struktur AG, Dirk Farin and contributors): LGPL-3.0-or-later.',
  'Preferred C/C++ source, original build scripts and exact heic-to source are included under relink/licenses/:',
  'https://github.com/strukturag/libheif/tree/v1.23.6',
  'https://github.com/strukturag/libde265/tree/v1.0.16',
  readFileSync('licenses/RECOMBINE.txt', 'utf8'),
  readFileSync('licenses/decoder-provenance.json', 'utf8'),
  readFileSync('licenses/libheif-COPYING.txt', 'utf8'),
  readFileSync('licenses/libde265-COPYING.txt', 'utf8'),
  'Compiler runtime notices (attribution snapshots, not a claim identifying the upstream compiler version):',
  ...['emscripten-LICENSE.txt', 'musl-COPYRIGHT.txt', 'libcxx-LICENSE.txt', 'libcxxabi-LICENSE.txt', 'compiler-rt-LICENSE.txt'].map(
    path => readFileSync(`licenses/${path}`, 'utf8'),
  ),
]
await writeFile('dist/THIRD-PARTY-NOTICES.txt', notices.join('\n\n'))
await writeFile('.test-results/build-metafile.json', JSON.stringify(result.metafile, null, 2))

console.log(`built @r2ware/sdk v${pkg.version} -> dist/r2ware.min.{js,css}`)
