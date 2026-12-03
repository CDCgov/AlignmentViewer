# AGENTS.md — AlignmentViewer

## What this is

A dependency-free browser widget that renders genome (or any alphabet) sequence
alignments to an HTML5 `<canvas>`. One entry point, UMD-wrapped:

```js
alignmentViewer(seqs, config).then(canvas => document.body.appendChild(canvas));
```

- `seqs` — array of strings, or objects with a string `seq` property (e.g. `{ id, seq: 'ACTG...' }`).
  Input objects are never mutated; sequences are uppercased into a local copy.
- `config` — optional. `width` (default 1), `height` (default 1) are per-cell pixels
  (not figure size). `start` (default 0) and `end` (default: the longest length, exclusive)
  pick the columns to draw. `showChar` (default false) renders characters — slow, use with care.
  `colors` maps nucleotide → color (defaults: A `#ccff00`, C `#ffff00`, G `#ff9900`,
  T and U `#ff6600`, gap `-` `#cccccc`, `ambig` `#ffffff`). `label` (default: sequence
  count and length) is the canvas's `aria-label`; the canvas has `role="img"`.
  `worker` (default: by size) draws in a Web Worker; see below.
  `alignmentViewer.schemes` has frozen color objects for `config.colors`: `colorblind`
  (nucleotides) and `taylor`, `clustal`, `zappo`, `hydrophobicity` (amino acids).
  Unknown options and multi-character color keys are ignored with a `console.warn`,
  once per key per page.
- The function returns a Promise. Small alignments are drawn synchronously, large ones
  in a worker. Invalid arguments reject with a `TypeError`; nothing throws synchronously.

## Repository layout

- `index.js` — **the entire library** (UMD: AMD / CommonJS / global). No build step
  beyond minification; keep it self-contained and dependency-free.
- `index.d.ts` — hand-written types; keep in step with `index.js`.
- `dist/alignment-viewer.js` — symlink to `index.js` (used by demo/benchmark).
- `dist/alignment-viewer.min.js` — minified build, **checked in**; rebuild after edits.
- `demo/`, `benchmark/` — standalone HTML pages that load the symlinked build.
- `package.json`, `package-lock.json` — build tooling only. The npm package contains only
  `index.js`, `index.d.ts`, `dist/alignment-viewer.min.js` and docs (the `files` list in `package.json`).
  There is deliberately no `exports` map, because downstream code imports
  `dist/alignment-viewer.min.js` directly.

## Commands

- Install: `npm install`
- Build: `npm run build` — cleans `dist/*.min.js`, then `uglify-js` → `dist/alignment-viewer.min.js`,
  compressed and mangled (`directives=false` keeps `'use strict'`).
  Run this after changing `index.js`.
- Serve locally: `npm start` — `http-server`; open `/demo/` and `/benchmark/`.
- Unit tests: `npm test` — `index.test.js` in Node, with a canvas stub that rasterizes in
  memory. It also tests the minified build, so run `npm run build` first.
- Browser tests: `npm run test:browser` — `index.browser.test.js` compares pixels with a
  reference renderer. Needs `npx playwright install chromium` once; set
  `BROWSERS=chromium,firefox,webkit` for more.
- Benchmark: `npm run bench` — `alignment-viewer.bench.js`, in a real browser.
- Lint: `npm run lint` (flat config in `eslint.config.mjs`).
- CI: `.github/workflows/ci.yml` runs lint, unit and browser tests, and a check that the checked-in
  `dist/alignment-viewer.min.js` matches a fresh build.

## Conventions & gotchas

- Cells and canvas both use `Math.ceil(width)`/`Math.ceil(height)`; canvas size is
  `(end - start) * ceil(width)` (by default `longest * ceil(width)`) by `n * ceil(height)`.
- The promise rejects when the canvas is unusable (exceeds browser limits). Large
  canvases are checked by filling and reading back one pixel; small ones are not.
- Opaque colors are drawn by writing `ImageData` in bands (bounded memory); if any color
  is not plain `#rrggbb` once resolved, everything is drawn with `fillRect` instead.
- All drawing code is inside `painter()`, whose source (`'(' + painter + ')()'`) also runs
  as a `blob:` Worker. It must not reference anything outside itself; the unit tests run
  the worker source from both `index.js` and the minified build to catch this.
- The worker sends bands back as pixels (opaque colors) or `ImageBitmap`s (translucent
  colors, `showChar`), and the main thread puts them on the canvas together at the end
  (WebKit copies the whole canvas on each later-task write). Any worker failure falls
  back to drawing on the main thread, so results never depend on worker support.
- Resolve colors by reading `fillStyle` back, never `getImageData`: privacy browsers
  distort pixel readback.
- Browser-only (`document`, Canvas 2D). Do not add Node-only APIs.
- `demo/` and `benchmark/` use `dist/alignment-viewer.js` (the symlink) — edit
  `index.js`, never the symlink or the minified file directly.
- Fix the README when touching the public API.
- License: Apache-2.0 / CC0 for US government work. Public contributions: see
  [CONTRIBUTING.md](CONTRIBUTING.md) (PRs require ≥7 days review + majority +1).
