import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import alignmentViewer from './index.js';

// Stubbed canvas / 2D context that rasterizes fills and ImageData in memory, so
// these tests check pixels without a browser. Real browsers: index.browser.test.js

const hex = (pixel) => '#' + [0, 8, 16].map((s) => ((pixel >>> s) & 255).toString(16).padStart(2, '0')).join('');

class Fake2DContext {
  #fillStyle = '#000000';

  constructor(canvas) {
    this.canvas = canvas;
    this.raster = new Uint32Array(canvas.width * canvas.height);
    this.fillRectCalls = [];
    this.fillTextCalls = [];
    this.putImageDataCalls = [];
    this.imageDataPixels = 0;
    this.getImageDataCalls = 0;
    this.font = null;
    this.textAlign = null;
    this.textBaseline = null;
  }

  // Like a browser: normalizes valid colors and ignores invalid ones
  get fillStyle() { return this.#fillStyle; }
  set fillStyle(v) {
    if (v === 'black') this.#fillStyle = '#000000';
    else if (/^#[0-9a-f]{6}$/i.test(v)) this.#fillStyle = v.toLowerCase();
    else if (/^rgba\(/.test(v)) this.#fillStyle = v;
  }

  getImageData() {
    this.getImageDataCalls++;
    if (stub.probe === 'throw') throw new Error('NS_ERROR_FAILURE');
    if (stub.probe === 'zeros') return { data: [0, 0, 0, 0] };
    return { data: [10, 20, 30, 255] };
  }

  createImageData(width, height) {
    this.imageDataPixels = Math.max(this.imageDataPixels, width * height);
    return { width, height, data: new Uint8ClampedArray(width * height * 4) };
  }

  putImageData(image, dx, dy, sx, sy, w, h) {
    this.putImageDataCalls.push({ dx, dy, sx, sy, w, h });
    const source = new Uint32Array(image.data.buffer);
    for (let y = 0; y < h; y++) {
      const from = (sy + y) * image.width + sx;
      this.raster.set(source.subarray(from, from + w), (dy + sy + y) * this.canvas.width + dx + sx);
    }
  }

  fillRect(x, y, w, h) {
    this.fillRectCalls.push({ x, y, w, h, fillStyle: this.fillStyle });
    const m = /^#(..)(..)(..)$/.exec(this.fillStyle);
    if (!m) return;
    const pixel = (parseInt(m[1], 16) | (parseInt(m[2], 16) << 8) | (parseInt(m[3], 16) << 16) | (255 << 24)) >>> 0;
    for (let r = y; r < y + h; r++) {
      const row = r * this.canvas.width;
      this.raster.fill(pixel, row + x, row + x + w);
    }
  }

  fillText(text, x, y, maxWidth) {
    this.fillTextCalls.push({ text, x, y, maxWidth, fillStyle: this.fillStyle });
  }

  // Every pixel as rows of colors
  get colors() {
    const { width, height } = this.canvas;
    return Array.from({ length: height }, (_, y) =>
      Array.from(this.raster.subarray(y * width, (y + 1) * width), hex));
  }
}

// Per-test failure knobs, reset in beforeEach.
let stub;

function makeCanvasStub() {
  let w = 0;
  let h = 0;
  let ctx = null;
  const attributes = {};
  return {
    attributes,
    setAttribute(name, value) { attributes[name] = String(value); },
    getAttribute(name) { return name in attributes ? attributes[name] : null; },
    // stub.clampTo mimics browsers falling back to 300x150 for absurd sizes
    get width() { return w; },
    set width(v) { w = stub.clampTo ? stub.clampTo.width : v; },
    get height() { return h; },
    set height(v) { h = stub.clampTo ? stub.clampTo.height : v; },
    getContext(kind) {
      if (kind !== '2d') throw new Error('unsupported context: ' + kind);
      if (stub.nullContext) return null;
      ctx = ctx || new Fake2DContext(this);
      return ctx;
    },
  };
}

let createdCanvases;

beforeEach(() => {
  createdCanvases = [];
  stub = { probe: 'ok', clampTo: null, nullContext: false };
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') throw new Error('unsupported element: ' + tag);
      const canvas = makeCanvasStub();
      createdCanvases.push(canvas);
      return canvas;
    },
  };
});

afterEach(() => {
  delete globalThis.document;
});

async function render(seqs, config) {
  createdCanvases = [];
  const canvas = await alignmentViewer(seqs, config);
  expect(createdCanvases).toEqual([canvas]);
  return { canvas, ctx: canvas.getContext('2d') };
}

const colorsOf = async (seqs, config) => (await render(seqs, config)).ctx.colors;

const A = '#ccff00', C = '#ffff00', G = '#ff9900', T = '#ff6600', W = '#ffffff', GAP = '#cccccc';

// What the cells should look like, one color per pixel
function expected(cells, cw, ch) {
  return cells.flatMap((row) => Array.from({ length: ch }, () => row.flatMap((c) => Array(cw).fill(c))));
}

describe('alignmentViewer', () => {
  it('exports a function that returns a Promise', () => {
    expect(typeof alignmentViewer).toBe('function');
    expect(alignmentViewer([{ seq: 'ACGT' }])).toBeInstanceOf(Promise);
  });

  it('sizes the canvas to longest sequence x number of sequences', async () => {
    const { canvas } = await render([{ seq: 'ACG' }, { seq: 'ACGTA' }], { width: 3, height: 2 });
    expect([canvas.width, canvas.height]).toEqual([15, 4]);
  });

  it('defaults to 1px cells and no showChar', async () => {
    const { ctx } = await render([{ seq: 'AC' }, { seq: 'TG' }]);
    expect(ctx.colors).toEqual([[A, C], [T, G]]);
    expect(ctx.fillTextCalls).toHaveLength(0);
    expect(ctx.font).toBeNull();
  });

  it.each([[1, 1], [2, 3], [5, 1], [1, 4]])('fills each cell exactly at %ix%i', async (width, height) => {
    expect(await colorsOf([{ seq: 'ACGT' }, { seq: 'AG' }, { seq: '' }], { width, height }))
      .toEqual(expected([[A, C, G, T], [A, G, W, W], [W, W, W, W]], width, height));
  });

  it('draws characters without a color as ambig', async () => {
    expect(await colorsOf([{ seq: 'ANX*Gİ￿' }])).toEqual([[A, W, W, W, G, W, W]]);
  });

  it('draws gaps in their own color, distinct from ambiguous bases', async () => {
    expect(await colorsOf(['A-N-'])).toEqual([[A, GAP, W, GAP]]);
  });

  it('colors U (RNA) like T', async () => {
    expect(await colorsOf(['ACGU', 'acgu'])).toEqual([[A, C, G, T], [A, C, G, T]]);
  });

  it('accepts strings, objects and a mix', async () => {
    const objects = await colorsOf([{ seq: 'ACGT' }, { seq: 'TT' }]);
    expect(await colorsOf(['ACGT', 'TT'])).toEqual(objects);
    expect(await colorsOf(['ACGT', { id: 1, seq: 'TT' }])).toEqual(objects);
  });

  it('renders lowercase sequences the same as uppercase ones', async () => {
    expect(await colorsOf(['acgt'])).toEqual([[A, C, G, T]]);
  });

  it('rounds fractional cell sizes up', async () => {
    expect(await colorsOf(['AG', 'CT'], { width: 1.2, height: 2.1 }))
      .toEqual(expected([[A, G], [C, T]], 2, 3));
  });

  it('accepts numeric strings, and treats undefined as the default', async () => {
    expect(await colorsOf(['AG'], { width: '3', height: '2' })).toEqual(expected([[A, G]], 3, 2));
    expect(await colorsOf(['AG'], { width: undefined, height: undefined })).toEqual([[A, G]]);
    expect(await colorsOf(['AG'], null)).toEqual([[A, G]]);
  });

  it('draws every row when there are several bands, with bounded memory', async () => {
    // 8192 x 64 pixels per row of cells: 8 rows per band, so 8 + 8 + 4
    const seqs = Array.from({ length: 20 }, (_, i) => 'ACGT'[i % 4]);
    const { ctx } = await render(seqs, { width: 8192, height: 64 });
    expect(ctx.putImageDataCalls.map((c) => [c.dy, c.h])).toEqual([[0, 512], [512, 512], [1024, 256]]);
    expect(ctx.imageDataPixels).toBeLessThanOrEqual(1 << 22);
    for (let i = 0; i < 20; i++) {
      for (const y of [i * 64, i * 64 + 63]) {
        expect(hex(ctx.raster[y * 8192])).toBe([A, C, G, T][i % 4]);
        expect(hex(ctx.raster[y * 8192 + 8191])).toBe([A, C, G, T][i % 4]);
      }
    }
  });

  it('draws rows of cells that are larger than a band', async () => {
    const { ctx } = await render(['A', 'G'], { width: 100000, height: 50 });
    expect(ctx.putImageDataCalls.map((c) => [c.dy, c.h])).toEqual([[0, 50], [50, 50]]);
    expect([ctx.raster.at(0), ctx.raster.at(-1)].map(hex)).toEqual([A, G]);
  });

  it('does not carry cells over from one band to the next', async () => {
    const { ctx } = await render([...Array(8).fill('AA'), 'A', ''], { width: 4096, height: 64 });
    expect(hex(ctx.raster[8 * 64 * 8192 + 4096])).toBe(W);
    expect(hex(ctx.raster[9 * 64 * 8192])).toBe(W);
  });

  describe('colors', () => {
    it('merges partial overrides with the defaults', async () => {
      expect(await colorsOf(['ACGN-'], { colors: { A: '#123456', ambig: '#000000' } }))
        .toEqual([['#123456', C, G, '#000000', GAP]]);
    });

    it('supports other alphabets, whatever the key order', async () => {
      expect(await colorsOf(['PC*'], { colors: { ambig: '#333333', P: '#111111', '*': '#222222' } }))
        .toEqual([['#111111', C, '#222222']]);
    });

    it('matches lowercase keys, which override the uppercase default', async () => {
      expect(await colorsOf(['Aa'], { colors: { a: '#123456' } })).toEqual([['#123456', '#123456']]);
    });

    it('matches lowercase keys alongside ambig, without changing the colors given', async () => {
      const colors = { a: '#123456', p: '#111111', ambig: '#000000' };
      expect(await colorsOf(['apCN'], { colors })).toEqual([['#123456', '#111111', C, '#000000']]);
      expect(colors).toEqual({ a: '#123456', p: '#111111', ambig: '#000000' });
    });

    it('lets the gap and U colors be overridden', async () => {
      expect(await colorsOf(['-UT'], { colors: { '-': '#000000', u: '#123456' } }))
        .toEqual([['#000000', '#123456', T]]);
    });

    it('ignores undefined colors and null', async () => {
      expect(await colorsOf(['AC'], { colors: { A: undefined } })).toEqual([[A, C]]);
      expect(await colorsOf(['AC'], { colors: null })).toEqual([[A, C]]);
    });

    it('does not modify the colors it is given', async () => {
      const colors = Object.freeze({ a: '#123456' });
      await render(['A'], Object.freeze({ colors }));
      expect(colors).toEqual({ a: '#123456' });
    });

    it('falls back to rects for colors that are not opaque hex', async () => {
      const { ctx } = await render(['ACA'], { width: 2, height: 3, colors: { A: 'rgba(1, 2, 3, 0.5)' } });
      expect(ctx.putImageDataCalls).toHaveLength(0);
      expect(ctx.fillRectCalls).toContainEqual({ x: 0, y: 0, w: 2, h: 3, fillStyle: 'rgba(1, 2, 3, 0.5)' });
      expect(ctx.fillRectCalls).toContainEqual({ x: 4, y: 0, w: 2, h: 3, fillStyle: 'rgba(1, 2, 3, 0.5)' });
      expect(ctx.fillRectCalls).toContainEqual({ x: 2, y: 0, w: 2, h: 3, fillStyle: C });
      expect(ctx.fillRectCalls).toHaveLength(4); // background + 3 cells
    });
  });

  it('resolves with a 0x0 canvas for an empty list', async () => {
    const { canvas } = await render([]);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it('resolves for sequences that are all empty', async () => {
    const { canvas } = await render(['', '']);
    expect([canvas.width, canvas.height]).toEqual([0, 2]);
  });

  describe('showChar', () => {
    it('centers characters in cells', async () => {
      const { ctx } = await render(['ACG'], { width: 10, height: 10, showChar: true });
      expect(ctx.font).toBe('8px monospace');
      expect(ctx.textAlign).toBe('center');
      expect(ctx.textBaseline).toBe('middle');
      expect(ctx.fillTextCalls.map((c) => [c.text, c.x, c.y, c.maxWidth, c.fillStyle])).toEqual([
        ['A', 5, 5, 10, '#000000'], ['C', 15, 5, 10, '#000000'], ['G', 25, 5, 10, '#000000'],
      ]);
    });

    it('clamps the font size to at least 1px, always an integer', async () => {
      for (const [height, px] of [[1, 1], [2, 1], [3, 1], [4, 2], [4.5, 3]]) {
        const { ctx } = await render(['A'], { width: 4, height, showChar: true });
        expect(ctx.font).toBe(px + 'px monospace');
      }
    });
  });

  it('does not mutate input objects, which may be frozen', async () => {
    const seqs = Object.freeze([Object.freeze({ id: 'a', seq: 'ac' }), Object.freeze({ id: 'b', seq: 'GT' })]);
    const { ctx } = await render(seqs, { width: 2, height: 2, showChar: true });
    expect(seqs).toEqual([{ id: 'a', seq: 'ac' }, { id: 'b', seq: 'GT' }]);
    expect(ctx.fillTextCalls.map((c) => c.text)).toEqual(['A', 'C', 'G', 'T']);
  });

  describe('invalid arguments reject with a TypeError', () => {
    it.each([
      ['no sequences', [], /seqs must be an array/],
      ['null sequences', [null], /seqs must be an array/],
      ['one string', ['ACGT'], /seqs must be an array/],
      ['a null item', [['A', null]], /seqs\[1\] must be/],
      ['an undefined item', [[undefined]], /seqs\[0\] must be/],
      ['an item with no seq', [[{ seq: 'A' }, { id: 1 }]], /seqs\[1\] must be/],
      ['a seq that is not a string', [[{ seq: 5 }]], /seqs\[0\] must be/],
      ['zero width', [['A'], { width: 0 }], /config\.width .* got 0/],
      ['negative width', [['A'], { width: -1 }], /config\.width .* got -1/],
      ['slightly negative width', [['A'], { width: -0.5 }], /config\.width/],
      ['text width', [['A'], { width: 'x' }], /config\.width .* got x/],
      ['blank width', [['A'], { width: '' }], /config\.width/],
      ['NaN height', [['A'], { height: NaN }], /config\.height .* got NaN/],
      ['infinite height', [['A'], { height: Infinity }], /config\.height/],
      ['null height', [['A'], { height: null }], /config\.height .* got null/],
      ['boolean height', [['A'], { height: true }], /config\.height/],
      ['an invalid color', [['A'], { colors: { C: 'nope' } }], /config\.colors\.C .* nope/],
      ['a null color', [['A'], { colors: { C: null } }], /config\.colors\.C/],
      ['an invalid ambig color', [['A'], { colors: { ambig: '' } }], /config\.colors\.ambig/],
      ['a label that is not a string', [['A'], { label: 5 }], /config\.label must be a string, but got 5/],
      ['a null label', [['A'], { label: null }], /config\.label/],
    ])('%s', async (_, args, message) => {
      const promise = alignmentViewer(...args); // must not throw synchronously
      await expect(promise).rejects.toBeInstanceOf(TypeError);
      await expect(promise).rejects.toThrow(message);
    });
  });

  describe('accessibility', () => {
    it('labels the canvas as an image, with its size', async () => {
      const { canvas } = await render(['ACGT', 'AC', 'A']);
      expect(canvas.attributes).toEqual({ role: 'img', 'aria-label': 'Sequence alignment of 3 sequences, 4 positions long' });
    });

    it('uses singular words for one sequence or position', async () => {
      expect((await render(['A'])).canvas.attributes['aria-label']).toBe('Sequence alignment of 1 sequence, 1 position long');
      expect((await render([])).canvas.attributes['aria-label']).toBe('Sequence alignment of 0 sequences, 0 positions long');
    });

    it('takes the label from config.label', async () => {
      expect((await render(['A'], { label: 'Spike protein' })).canvas.attributes['aria-label']).toBe('Spike protein');
      expect((await render(['A'], { label: undefined })).canvas.attributes['aria-label']).toMatch(/^Sequence alignment/);
    });
  });

  // The library warns once per key per page, and this file shares one copy of it,
  // so each test uses keys no other test uses.
  describe('unknown options', () => {
    let warn;
    beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
    afterEach(() => { warn.mockRestore(); });

    it('warns that showID was removed, once, and still draws', async () => {
      expect(await colorsOf(['AC'], { showID: true })).toEqual([[A, C]]);
      await render(['AC'], { showID: true });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/config\.showID: it was removed/);
    });

    it('warns about other unknown options once each', async () => {
      await render(['A'], { widht: 3, foo: 1 });
      await render(['A'], { widht: 3 });
      expect(warn.mock.calls.map((c) => c[0])).toEqual([
        'alignmentViewer: ignoring config.widht: it is not a known option',
        'alignmentViewer: ignoring config.foo: it is not a known option',
      ]);
    });

    it('warns about color keys longer than one character, other than ambig', async () => {
      expect(await colorsOf(['A-'], { colors: { gap: '#000000', ambig: '#000000' } })).toEqual([[A, GAP]]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/config\.colors\.gap: keys must be a single character or "ambig"/);
    });

    it('does not warn about known options', async () => {
      await render(['A'], { width: 1, height: 1, showChar: false, colors: { A: '#000000' }, label: 'x' });
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('unusable canvases', () => {
    const huge = { width: 100000, height: 1 };

    it('rejects when the canvas dimensions do not stick', async () => {
      stub.clampTo = { width: 300, height: 150 };
      await expect(alignmentViewer(['A'], huge)).rejects.toThrow(/100000x1 canvas/);
    });

    it('rejects when getContext returns null', async () => {
      stub.nullContext = true;
      await expect(alignmentViewer(['AC'], { width: 2, height: 3 })).rejects.toThrow(/4x3 canvas/);
    });

    it.each(['throw', 'zeros'])('rejects when the probe of a large canvas fails (%s)', async (probe) => {
      stub.probe = probe;
      await expect(alignmentViewer(['A'], huge)).rejects.toThrow(/100000x1 .*exceeds this browser's canvas limits/);
    });

    it('rejects on area alone (both dimensions under 8192)', async () => {
      stub.probe = 'zeros';
      await expect(alignmentViewer(['A'], { width: 4096, height: 4096 })).rejects.toThrow(/4096x4096/);
    });

    it('resolves a large canvas whose probe reads back a real pixel', async () => {
      const { canvas, ctx } = await render(['A'], huge);
      expect(canvas.width).toBe(100000);
      expect(ctx.getImageDataCalls).toBe(1);
    });

    it('never reads pixels back from small canvases', async () => {
      stub.probe = 'zeros';
      expect((await render(['ACGT', 'AC'], { width: 8, height: 8 })).ctx.getImageDataCalls).toBe(0);
      expect((await render(['A'], { width: 8192 })).ctx.getImageDataCalls).toBe(0);
    });

    it('does not probe a zero-width canvas even when tall', async () => {
      stub.probe = 'throw';
      expect((await render([''], { height: 100000 })).ctx.getImageDataCalls).toBe(0);
    });
  });

  describe.each(['./index.js', './dist/alignment-viewer.min.js'])('%s as a script', (file) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');

    it('exposes a browser global', () => {
      const self = {};
      vm.runInNewContext(source, { self });
      expect(typeof self.alignmentViewer).toBe('function');
    });

    it('defines an AMD module', () => {
      const self = {};
      let exported;
      const define = (deps, factory) => { exported = factory(); };
      define.amd = {};
      vm.runInNewContext(source, { self, define });
      expect(typeof exported).toBe('function');
      expect(exported).toBe(self.alignmentViewer);
    });

    it('defines a CommonJS module', () => {
      const module = { exports: {} };
      vm.runInNewContext(source, { module });
      expect(typeof module.exports).toBe('function');
    });
  });
});
