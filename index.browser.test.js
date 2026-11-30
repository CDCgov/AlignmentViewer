// Runs in real browsers: npm run test:browser
import { describe, it, expect } from 'vitest';
import { generateSequences } from './bench-helpers.js';
import './index.js'; // UMD: sets the global

const { alignmentViewer } = globalThis;

const DEFAULTS = { A: '#ccff00', C: '#ffff00', G: '#ff9900', T: '#ff6600', U: '#ff6600', '-': '#cccccc', ambig: '#ffffff' };

// The simplest possible renderer, to compare with: one fillRect per cell
function reference(seqs, cw, ch, colors = DEFAULTS) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(...seqs.map((s) => s.seq.length)) * cw;
  canvas.height = seqs.length * ch;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = colors.ambig;
  context.fillRect(0, 0, canvas.width, canvas.height);
  seqs.forEach(({ seq }, row) => [...seq].forEach((c, col) => {
    if (!colors[c]) return;
    context.fillStyle = colors[c];
    context.fillRect(col * cw, row * ch, cw, ch);
  }));
  return canvas;
}

// Compares every pixel without printing them all when they differ
function differences(a, b) {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  const [p, q] = [a, b].map((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
  let count = 0;
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) count++;
  return count;
}

function ragged(n, k) {
  return generateSequences(n, k, 'ACGTUN-').map((s, i) => ({ seq: s.seq.slice(0, k - (i % 7) * 3) }));
}

// The same pixels, whether drawn on this thread or in a worker
describe.each([false, true])('pixels match a reference renderer (worker: %s)', (worker) => {
  it.each([[1, 1], [2, 3], [3, 2], [10, 10], [1, 7], [7, 1]])('%ix%i cells', async (width, height) => {
    const seqs = ragged(40, 120);
    expect(differences(await alignmentViewer(seqs, { width, height, worker }), reference(seqs, width, height))).toBe(0);
  });

  it('several bands', async () => {
    const seqs = ragged(2500, 2048);
    expect(differences(await alignmentViewer(seqs, { worker }), reference(seqs, 1, 1))).toBe(0);
  });

  it('lowercase strings', async () => {
    const seqs = ragged(10, 50);
    const lower = seqs.map((s) => s.seq.toLowerCase());
    expect(differences(await alignmentViewer(lower, { worker }), reference(seqs, 1, 1))).toBe(0);
  });

  it.each([
    ['named', { A: 'lightgreen', C: 'hsl(120 50% 50%)', G: 'rgb(1, 2, 3)' }],
    ['translucent', { A: 'rgba(255, 0, 0, 0.5)' }],
    ['translucent ambig', { ambig: 'rgba(0, 0, 255, 0.25)' }],
    ['wide gamut', { A: 'oklch(0.7 0.1 200)' }],
    ['colorblind scheme', alignmentViewer.schemes.colorblind],
    ['taylor scheme', alignmentViewer.schemes.taylor],
  ])('%s colors', async (_, colors) => {
    const seqs = ragged(20, 60);
    expect(differences(
      await alignmentViewer(seqs, { width: 3, height: 3, colors, worker }),
      reference(seqs, 3, 3, { ...DEFAULTS, ...colors }),
    )).toBe(0);
  });
});

it('draws characters', async () => {
  const seqs = ragged(3, 20);
  const size = { width: 12, height: 12 };
  expect(differences(
    await alignmentViewer(seqs, { ...size, showChar: true }), await alignmentViewer(seqs, size),
  )).toBeGreaterThan(0);
});

it('draws the same characters in a worker', async () => {
  const seqs = ragged(30, 40);
  const config = { width: 12, height: 12, showChar: true };
  expect(differences(
    await alignmentViewer(seqs, { ...config, worker: true }), await alignmentViewer(seqs, { ...config, worker: false }),
  )).toBe(0);
});

describe('workers', () => {
  // Counts jobs sent to the library's worker, and bands it sends back: pixels for
  // putImageData(image, x, y), as this thread uses the 7-argument form, or bitmaps.
  // The library keeps one worker for the page, so this patches prototypes.
  function spyOnWorkers() {
    const proto = CanvasRenderingContext2D.prototype;
    const { postMessage } = Worker.prototype;
    const { drawImage, putImageData } = proto;
    const spy = { jobs: 0, bands: 0 };
    Worker.prototype.postMessage = function (...args) { spy.jobs++; return postMessage.apply(this, args); };
    proto.drawImage = function (...args) {
      if (args[0] instanceof ImageBitmap) spy.bands++;
      return drawImage.apply(this, args);
    };
    proto.putImageData = function (...args) {
      if (args.length === 3) spy.bands++;
      return putImageData.apply(this, args);
    };
    spy.restore = () => Object.assign(Worker.prototype, { postMessage }) && Object.assign(proto, { drawImage, putImageData });
    return spy;
  }

  it('draws large alignments in a worker, and small ones here', async () => {
    const spy = spyOnWorkers();
    try {
      await alignmentViewer(ragged(10, 50));
      expect(spy).toMatchObject({ jobs: 0, bands: 0 });
      await alignmentViewer(ragged(2100, 2100)); // 4.4M pixels: two bands
      expect(spy).toMatchObject({ jobs: 1, bands: 2 });
      await alignmentViewer(ragged(2100, 2100), { worker: false });
      await alignmentViewer(ragged(10, 50), { worker: true });
      expect(spy).toMatchObject({ jobs: 2, bands: 3 });
    } finally {
      spy.restore();
    }
  });

  it('draws gradients here even when asked for a worker', async () => {
    const spy = spyOnWorkers();
    try {
      const gradient = document.createElement('canvas').getContext('2d').createLinearGradient(0, 0, 10, 0);
      gradient.addColorStop(0, 'red');
      gradient.addColorStop(1, 'blue');
      const canvas = await alignmentViewer(['AAAA'], { width: 10, height: 10, colors: { A: gradient }, worker: true });
      expect(spy.jobs).toBe(0);
      expect(canvas.width).toBe(40);
    } finally {
      spy.restore();
    }
  });

  it('draws several alignments at once', async () => {
    const all = [ragged(50, 80), ragged(60, 70), ragged(70, 60)];
    const canvases = await Promise.all(all.map((seqs) => alignmentViewer(seqs, { width: 2, height: 2, worker: true })));
    canvases.forEach((canvas, i) => expect(differences(canvas, reference(all[i], 2, 2))).toBe(0));
  });

  it('gives back an ordinary canvas, which can still be drawn on and exported', async () => {
    const canvas = await alignmentViewer(ragged(10, 50), { worker: true });
    canvas.getContext('2d').fillRect(0, 0, 1, 1);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve));
    expect(blob.type).toBe('image/png');
  });
});

it('is an image with an accessible name', async () => {
  const canvas = await alignmentViewer(['ACGT', 'AC']);
  expect(canvas.getAttribute('role')).toBe('img');
  expect(canvas.getAttribute('aria-label')).toBe('Sequence alignment of 2 sequences, 4 positions long');
});

it('rejects invalid colors', async () => {
  await expect(alignmentViewer(['AC'], { colors: { C: 'nope' } })).rejects.toThrow(/config\.colors\.C/);
});

it('rejects, rather than resolving with an unusable canvas', async () => {
  // Beyond the limits of some browsers, but not of others
  for (const width of [40000, 70000, 10000000, 5000000000]) {
    const canvas = await alignmentViewer(['A'], { width }).catch((e) => {
      expect(e.message).toMatch(/canvas limits/);
    });
    if (canvas) expect(canvas.getContext('2d').getImageData(0, 0, 1, 1).data[3]).toBe(255);
  }
});
