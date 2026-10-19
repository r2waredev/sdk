# Public contract & migration reference

The exhaustive list of hooks, config attributes, and backend endpoints the SDK
depends on, plus the mapping from the **legacy** (pre-SDK `site` bundle)
markup. Platform templates and external sites must move to the new hooks in one
coordinated cutover (no back-compat is shipped).

## Activation hooks (markup that turns a widget on)

| Widget         | Legacy                                   | New (SDK)                  |
| -------------- | ---------------------------------------- | -------------------------- |
| eSign trigger  | `class="esign-trigger"`                  | `data-r2-esign`            |
| Add to cart    | `data-add-to-cart`                       | `data-r2-add-to-cart`      |
| Cart always-on | `data-cart-show` (on `<body>`)           | `data-r2-cart-show`        |
| Share toolbar  | `data-share` (on `<html>`/`<body>`)      | `data-r2-share`            |
| Form uploads   | `data-controller="form-uploads"`         | `data-r2-uploads`          |
| Upload error   | `data-form-uploads-target="error"`       | `data-r2-uploads-error`    |
| Upload URL     | `data-form-uploads-url-value`            | `data-r2-uploads-url`      |
| Checkout done  | `id="checkout-success"`                  | `data-r2-checkout-success` |

## Config attributes (unchanged — the documented data API)

These carry per-element configuration and are **not** renamed:

- eSign: `data-template-id`, `data-document-name`, `data-signer-email`,
  `data-signer-name`, `data-redirect-url`, `data-metadata-*`
- Add to cart: `data-product-id`, `data-name`, `data-price`, `data-currency`,
  `data-image-url`, `data-esign-template-id`, `data-max-quantity`,
  `data-customizations`

## Generated element IDs / classes

| Purpose            | Legacy                       | New                        |
| ------------------ | ---------------------------- | -------------------------- |
| Floating cart icon | `#floating-cart-icon`        | `#r2-cart-icon`            |
| Floating cart badge| `#floating-cart-badge`       | `#r2-cart-badge`           |
| Share icon         | `#share-icon`                | `#r2-share-icon`           |
| Share modal overlay| `#share-modal-overlay`       | `#r2-share-modal-overlay`  |
| eSign loading      | `.esign-loading`             | `.r2-esign-loading`        |
| eSign error msg    | `.esign-error-message`       | `.r2-esign-error-msg`      |
| Upload busy        | `.is-uploading`              | `.r2-uploading`            |
| Toolbar singleton  | `window.__floatingToolbar`   | `window.__r2FloatingToolbar` |

Bootstrap-based chrome (`alert`, `btn-close`, `spinner-border`, `bi-*` icon
fonts) is gone — replaced by scoped `.r2-toast*` styles and inline SVG icons.

## Backend endpoints (owned by the platform, unchanged)

| Widget        | Endpoint                                   |
| ------------- | ------------------------------------------ |
| eSign         | `POST /api/esign/create-contract`          |
| Cart page     | `/app/shop/cart` (platform-served page)    |
| Share modal   | `/app/share/manage` (iframe, platform-served) |
| Form presign  | `POST /app/forms/presign`                  |
| Form submit   | `POST /app/forms/submit`                   |

## Scope notes

- **Cart page** (`/app/shop/cart`) is rendered and served by the platform, not
  the SDK. It consumes `R2.Cart` (or imports `Cart` from the package) for its
  storage API, but its rendering/discount/checkout logic stays in the platform — same as
  the eSign `sign`/`complete` pages and the carousel splitter.
- The shared `discount_code` / `checkout_session_id` sessionStorage keys are
  preserved so the eSign → Stripe Checkout hop still works.

## State persistence keys (localStorage / sessionStorage)

- `cart` (localStorage) — cart contents, schema `version: 2`
- `discount_code` (sessionStorage) — applied discount, survives the eSign hop
- `checkout_session_id`, `esign_document_id` (sessionStorage) — checkout flow

## Form uploads and private image preparation

`src/prepare-upload-image.js` exports `prepareUploadImage(file): Promise<File>`
for the form module only; it is not a package export or a window API.
Prepare one file at a time before presigning. JPEG/PNG use best-effort 2 MiB /
2560 px targets, preserve encoding/alpha, and retain original bytes if encoding
does not save bytes. HEIC/HEIF content converts its primary still to JPEG at
intermediate quality 0.95 and always returns a `.jpg` / `image/jpeg` file, even
when larger. JPEG bytes with a stale HEIC filename are renamed without HEIC
decoding. Empty/generic MIME is canonicalized from eligible extension/signature.
Other attachments are unchanged; this does not authorize BMP or alter backend
limits. Preparation never mutates a selected `FileList`. Retained originals may
still contain metadata.

Failure rejects with `ImagePreparationError`, a named-file actionable `message`,
`filename`, and underlying `cause`; callers must not silently upload the source
after failure. The form module calls it exactly once per selected file before
presign, then sends its returned name/type/bytes consistently to policy and S3.
Selections are snapshotted and processed sequentially, including the transfer,
under one group ID. Duplicate field names append in selection order. All raw
file inputs are disabled for the sole final native POST; `_attachments` maps
field names to ordered keys. Input FileLists are never replaced.

Busy state starts synchronously before any preparation await and prevents every
subsequent submit event (including Enter) from escaping to a native POST.
Original disabled states of file and submit controls are restored on preparation,
policy, transfer, or network failure; errors name the file and corrected
selections may be submitted. There is no automatic retry. Text-only enhanced
forms, unrelated forms, custom `data-r2-uploads-url`, and no-JS text submission
retain their existing path. Successful navigation still uses native form submit.

Dependencies are exact: `browser-image-compression@2.0.2` (MIT, `uzip`
`0.20201231.0` MIT) and `heic-to@1.6.6` (LGPL-3.0-or-later per its LICENSE).
The latter ships libheif 1.23.6 / libde265 1.0.16, both LGPL libraries; this is
not an MIT-only distribution. The production banner links to generated
`dist/THIRD-PARTY-NOTICES.txt`, containing dependency notices and full MIT /
LGPLv3 / GPLv3 texts (upstream library COPYING snapshots live in `licenses/`).
`dist/relink/` includes the SDK source, MIT license, lockfile, build inputs,
uncombined heic-to JavaScript and its exact npm gitHead source archive, and
libheif 1.23.6 / libde265 1.0.16 preferred C/C++ source and build scripts.
`dist/relink/licenses/RECOMBINE.txt` documents source modification/recombination
under LGPLv3 4(d)(0); `decoder-provenance.json` records exact URLs and hashes.
The package metadata identifies the combined MIT AND LGPL distribution.
The banner links to exact-version absolute npm/CDN notices, not an assumed
relative file beside a downstream Vite bundle. Those notices link the sources.
Downstream bundlers must also provide their corresponding application code and
recombination instructions, retain notices, and keep exact source available.
Unmodified SDK builds require no proprietary relinker or signing key.

Exact upstream README/decoder declarations identify the two C/C++ versions and
CSP-safe wasm2js flags; the shipped JS matches upstream byte-for-byte. No SDK
decoder patch is applied. Upstream does not identify its Emscripten version.
An independently bit-identical native rebuild is not claimed; GPLv3 section 1
does not require vendoring unmodified general-purpose tools/System Libraries.
The supplied sources include the actual upstream build-control scripts; no
concrete missing source input is identified by that upstream evidence. General
compiler-runtime license notices are included, explicitly not compiler-version
attestations. Distribution engineering is not legal advice or patent clearance;
there is no invented legal/operator approval gate.

`src/primary-heic.js` deliberately imports the pinned package's shipped
`src/lib/libheif-without-unsafe-eval.js`: the public `heicTo()` chooses item zero
instead of the primary still. The adapter uses `is_primary()`, frees every image
handle/context in `finally`, clears its canvas, and does not retain a decoder
instance/heap. Detection imports only `heic-to/src/index.js`'s `isHeic`; its
unused converter is tree-shaken. Importing `heic-to/csp` for detection embeds a
second 3 MB decoder as worker-source text and is intentionally avoided.
No dependency source is modified. Both exact-version internal paths and disposal
must be revalidated on every decoder upgrade using actual primary-item, rotated,
corrupt, and unsupported fixtures.

Regression smoke: `npm run test:images`, open `http://127.0.0.1:4171/` in a real
Chromium browser, then invoke `await window.runImagePreparationTests()` via CDP
or use its button. It uses actual encoders/decoder, disables Workers to make
these capability checks deterministic, and saves output images/results under
ignored `.test-results/image-preparation/` (outside published `dist/`). Fixture regeneration:
`uv run --no-project --with pillow python test/generate-image-fixtures.py`
(requires `heif-enc` and Noto Sans at the generator's font path).
All fixtures are generated nonsensitive artwork. The HEIF multi-item fixture
deliberately makes item 2 primary; the rotated fixture contains an `irot`.
This capability harness does not establish upload integration or real phones.

## Worker delivery, CSP, and production regression

Both the script-tag IIFE and bundled package include the CSP-safe decoder and
the compressor's main-thread implementation. The IIFE cannot code-split its
dynamic import: HEIC decoder code is delivered in the initial JS, but initialized
only when detected HEIC content needs conversion. No auxiliary decoder URL,
WASM fetch, or external image processing service is used.

HEIC decoding is **synchronous JavaScript on the main thread**, followed by
canvas JPEG encoding. It is not performed by the compressor's worker.
Compression requests `useWebWorker: true` with exact matching
`https://cdn.jsdelivr.net/npm/browser-image-compression@2.0.2/dist/browser-image-compression.js`.
When workers are unsupported or blocked the bundled implementation falls back
to the main thread. OffscreenCanvas is also optional. Compression failure still
rejects instead of silently uploading a source image.

Sites using workers must permit blob workers and that script origin under their
own CSP; do not add `unsafe-eval`. A stricter worker-blocking policy may use the
tested built-in main-thread path. Image bytes remain local until the existing
S3 POST; CDN requests fetch library code only. The SDK never changes site CSP.

Task 02 recorded a **3,231,893-byte** production JS bundle and **1,146-byte**
CSS file; the decoder contributes 3,148,141 minified JS bytes (one copy).
Task 04 distribution evidence records the revised notice banner's exact
artifact sizes/hashes and gzip measurement method. No auxiliary decoder asset
is fetched. Source/relink materials are not loaded during form use.

Responsiveness is a release concern, not a guarantee: the synthetic large PNG
caused ~22.6–23.7 second main-thread long tasks in forced-main/CSP-denied runs
on this desktop. Worker-enabled runs completed with observed maximum long tasks
of 98–223 ms, but HEIC decoding still runs on the main thread. A synthetic 48 MP
HEIC observed ~918 MB CDP backing storage and a ~2.9-second main-thread task;
these are desktop snapshots, not peak/native/mobile memory measurements.
Per the user's 2026-10-18 decision, real iOS Safari/Android checks (including
48 MP memory/readability) are user-owned post-production acceptance, not a
prepublication gate. Those criteria remain open; no phone compatibility or
reliable mobile performance claim is made.

Production regression: `npm run build`, then `npm run test:forms`; open
`http://127.0.0.1:4172/?shape=iife&mode=worker` and invoke
`await window.runFormLifecycleTests()` via real Chromium CDP. Repeat with
`shape=bundled` and modes `worker`, `main` (Workers and OffscreenCanvas absent),
and `blocked` (`worker-src 'none'`). The controlled local presign/storage server
parses actual multipart bytes and counts real native form POSTs. It is not real
S3, a published CDN release, Safari, or phone evidence. Results are saved under
ignored `.test-results/form-lifecycle/`. For no-JS preservation, disable page
JavaScript before loading and submit the text-only form to its iframe receiver.
The IIFE fixture uses a local exact-version npm-shaped script URL; it does not
represent a published modified `0.1.0`. Its CSP permits existing SDK inline style
attributes but no inline scripts or `unsafe-eval`; only `self` plus the pinned
CDN script origin and explicit worker policy are permitted. The current Dash
preview returned no CSP header/meta when observed; no policy was changed.

## Unreleased image-upload changes

- Prepare eligible attachments sequentially before policies; preserve ordered
  field/key mapping and upload prepared bytes with matching names/types.
- Prevent duplicate submits for the entire busy interval and recover original
  control states with named-file errors after preparation/network failures.
- Bundle exact pinned codecs, enforce versioned worker code, retain main-thread
  fallback, and distribute decoder notices/recombination materials.
- This release is substantially larger than the old dependency-free SDK.
  Measured production/gzip/decoder sizes and actual browser results are recorded
  in task 02 evidence. Desktop/private-storage checks passed; phone acceptance
  remains open for the user after production. Distribution sources/notices and
  recombination evidence are recorded in task 04; this is not legal advice.
  No Dash dependency or site CDN pin is changed by this distribution-only work.
