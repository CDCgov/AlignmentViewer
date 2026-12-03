(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], function () {
      return (root.alignmentViewer = factory());
    });
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.alignmentViewer = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_COLORS = {
    'A': '#ccff00',
    'C': '#ffff00',
    'G': '#ff9900',
    'T': '#ff6600',
    'U': '#ff6600',
    '-': '#cccccc',
    'ambig': '#ffffff'
  };

  // Ready-made colors to pass as config.colors, e.g. { colors: alignmentViewer.schemes.taylor }.
  // Protein values are from BioJS msa-colorschemes (Apache-2.0), which follow Jalview.
  // In protein schemes U is white, so it does not take T's color from the defaults.
  const SCHEMES = deepFreeze({
    // Okabe-Ito colors. Each pair of bases stays apart under simulated protanopia,
    // deuteranopia and tritanopia (CIEDE2000 >= 12, Machado et al. 2009).
    colorblind: { A: '#009e73', C: '#0072b2', G: '#f0e442', T: '#d55e00', U: '#d55e00' },
    // Taylor, Protein Engineering 10:743-746 (1997). The default nucleotide colors come from it.
    taylor: {
      A: '#ccff00', R: '#0000ff', N: '#cc00ff', D: '#ff0000', C: '#ffff00', Q: '#ff00cc', E: '#ff0066',
      G: '#ff9900', H: '#0066ff', I: '#66ff00', L: '#33ff00', K: '#6600ff', M: '#00ff00', F: '#00ff66',
      P: '#ffcc00', S: '#ff3300', T: '#ff6600', W: '#00ccff', Y: '#00ffcc', V: '#99ff00', U: '#ffffff'
    },
    // Clustal X's colors, by residue alone: Clustal X also leaves unconserved columns white.
    clustal: {
      A: '#80a0f0', R: '#f01505', N: '#00ff00', D: '#c048c0', C: '#f08080', Q: '#00ff00', E: '#c048c0',
      G: '#f09048', H: '#15a4a4', I: '#80a0f0', L: '#80a0f0', K: '#f01505', M: '#80a0f0', F: '#80a0f0',
      P: '#ffff00', S: '#00ff00', T: '#00ff00', W: '#80a0f0', Y: '#15a4a4', V: '#80a0f0', U: '#ffffff'
    },
    // By physicochemical property (Zappo)
    zappo: {
      A: '#ffafaf', R: '#6464ff', N: '#00ff00', D: '#ff0000', C: '#ffff00', Q: '#00ff00', E: '#ff0000',
      G: '#ff00ff', H: '#6464ff', I: '#ffafaf', L: '#ffafaf', K: '#6464ff', M: '#ffafaf', F: '#ffc800',
      P: '#ff00ff', S: '#00ff00', T: '#00ff00', W: '#ffc800', Y: '#ffc800', V: '#ffafaf', U: '#ffffff'
    },
    // Kyte-Doolittle, J Mol Biol 157:105-132 (1982): most hydrophobic red, most hydrophilic blue
    hydrophobicity: {
      A: '#ad0052', B: '#0c00f3', C: '#c2003d', D: '#0c00f3', E: '#0c00f3', F: '#cb0034', G: '#6a0095',
      H: '#1500ea', I: '#ff0000', K: '#0000ff', L: '#ea0015', M: '#b0004f', N: '#0c00f3', P: '#4600b9',
      Q: '#0c00f3', R: '#0000ff', S: '#5e00a1', T: '#61009e', U: '#ffffff', V: '#f60009', W: '#5b00a4',
      X: '#680097', Y: '#4f00b0', Z: '#0c00f3'
    }
  });

  function deepFreeze(object) {
    Object.keys(object).forEach(key => Object.freeze(object[key]));
    return Object.freeze(object);
  }

  const OPTIONS = ['width', 'height', 'start', 'end', 'showChar', 'colors', 'label', 'worker'];
  const REMOVED_OPTIONS = {
    showID: 'it was removed, and row IDs are not drawn'
  };

  // Each unknown option is reported once per page, not on every render
  const warned = new Set();
  function warnOnce(key, message) {
    if (warned.has(key)) return;
    warned.add(key);
    if (typeof console !== 'undefined' && console.warn) console.warn('alignmentViewer: ' + message);
  }

  function checkOptions(config) {
    Object.keys(config).forEach(key => {
      if (OPTIONS.indexOf(key) !== -1) return;
      const reason = Object.prototype.hasOwnProperty.call(REMOVED_OPTIONS, key) ? REMOVED_OPTIONS[key] : 'it is not a known option';
      warnOnce('config.' + key, 'ignoring config.' + key + ': ' + reason);
    });
  }

  // Uppercased copies of the sequences: the caller's objects are not modified.
  function normalizeSequences(seqs) {
    if (!Array.isArray(seqs)) {
      throw new TypeError('alignmentViewer: seqs must be an array');
    }
    const rows = [];
    for (let i = 0; i < seqs.length; i++) {
      const s = seqs[i];
      const seq = typeof s === 'string' ? s : s && s.seq;
      if (typeof seq !== 'string') {
        throw new TypeError('alignmentViewer: seqs[' + i + '] must be a string or an object with a string "seq" property');
      }
      rows.push(seq.toUpperCase());
    }
    return rows;
  }

  // Whole-pixel cell size. Numeric strings (e.g. from an <input>) are accepted.
  function cellSize(config, name) {
    const value = config[name];
    if (value === undefined) return 1;
    const size = typeof value === 'number' || typeof value === 'string' ? Math.ceil(Number(value)) : NaN;
    if (!Number.isFinite(size) || size <= 0) {
      throw new TypeError('alignmentViewer: config.' + name + ' must be a positive number, but got ' + String(value));
    }
    return size;
  }

  // A 0-based column index. Numeric strings (e.g. from an <input>) are accepted.
  function columnIndex(config, name, fallback) {
    const value = config[name];
    if (value === undefined) return fallback;
    const blank = typeof value === 'string' && value.trim() === '';
    const index = !blank && (typeof value === 'number' || typeof value === 'string') ? Number(value) : NaN;
    if (!Number.isInteger(index) || index < 0) {
      throw new TypeError('alignmentViewer: config.' + name + ' must be a whole number of 0 or more, but got ' + String(value));
    }
    return index;
  }

  // The columns to draw, [start, end). By default, all of them.
  function columnRange(config, longest) {
    const start = columnIndex(config, 'start', 0);
    const end = columnIndex(config, 'end', Math.max(start, longest));
    if (end < start) {
      throw new TypeError('alignmentViewer: config.end (' + end + ') must not be less than config.start (' + start + ')');
    }
    return { start, end };
  }

  // Merges colors over the defaults. Single-character keys match either case.
  function normalizeColors(colors) {
    const merged = Object.assign({}, DEFAULT_COLORS);
    Object.keys(colors || {}).forEach(key => {
      if (colors[key] === undefined) return;
      if (key === 'ambig') merged.ambig = colors[key];
      else if (key.length === 1) merged[key.toUpperCase()] = colors[key];
      else warnOnce('config.colors.' + key, 'ignoring config.colors.' + key + ': keys must be a single character or "ambig"');
    });
    return merged;
  }

  // Replaces each color with the browser's own form of it: "#rrggbb" if it is
  // opaque sRGB. Reads fillStyle back rather than a pixel, because some browsers
  // deliberately distort pixel readback to prevent fingerprinting.
  function resolveColors(context, colors) {
    const resolved = {};
    Object.keys(colors).forEach(key => {
      // An invalid color leaves fillStyle as it was
      context.fillStyle = '#000000';
      context.fillStyle = colors[key];
      const color = context.fillStyle;
      context.fillStyle = '#ffffff';
      context.fillStyle = colors[key];
      if (context.fillStyle !== color) {
        throw new TypeError('alignmentViewer: config.colors.' + key + ' is not a valid color: ' + String(colors[key]));
      }
      resolved[key] = color;
    });
    return resolved;
  }

  // All the drawing. Its source also runs in a Worker, so it must not use
  // anything from outside itself.
  function painter() {
    'use strict';

    // Pixels are drawn in bands of at most this many (or one row of cells, if
    // that is larger), so memory does not grow with the number of sequences.
    const MAX_BAND_PIXELS = 1 << 22;

    // Maps each UTF-16 code unit to a pixel, or is null if any color is not "#rrggbb".
    function pixelTable(colors) {
      const bytes = new Uint8Array(4);
      const pixel = new Uint32Array(bytes.buffer);
      const table = new Uint32Array(65536);
      const keys = Object.keys(colors);
      for (let i = 0; i < keys.length; i++) {
        const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colors[keys[i]]);
        if (!match) return null;
        bytes.set([parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16), 255]);
        if (keys[i] === 'ambig') {
          // Cells with a color of their own must survive this, in any key order
          for (let c = 0; c < table.length; c++) if (!table[c]) table[c] = pixel[0];
        } else {
          table[keys[i].charCodeAt(0)] = pixel[0];
        }
      }
      return table;
    }

    function fillPixels(pixels, rows, table, width, cw, ch) {
      pixels.fill(table[0]); // ambig
      for (let r = 0; r < rows.length; r++) {
        const seq = rows[r];
        const start = r * ch * width;
        for (let col = 0, p = start; col < seq.length; col++) {
          const pixel = table[seq.charCodeAt(col)];
          for (const end = p + cw; p < end; p++) pixels[p] = pixel;
        }
        for (let y = 1; y < ch; y++) {
          pixels.copyWithin(start + y * width, start, start + width);
        }
      }
    }

    // For colors that are not plain "#rrggbb" (translucent, wide-gamut, patterns).
    function drawRects(context, rows, colors, top, cw, ch) {
      Object.keys(colors).forEach(key => {
        if (key === 'ambig') return;
        context.fillStyle = colors[key];
        rows.forEach((seq, row) => {
          for (let col = 0; col < seq.length; col++) {
            if (seq[col] === key) context.fillRect(col * cw, top + row * ch, cw, ch);
          }
        });
      });
    }

    function drawChars(context, rows, top, cw, ch) {
      context.font = Math.max(1, ch - 2) + 'px monospace';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillStyle = 'black';
      rows.forEach((seq, row) => {
        for (let col = 0; col < seq.length; col++) {
          context.fillText(seq[col], col * cw + cw / 2, top + row * ch + ch / 2, cw);
        }
      });
    }

    // Draws job.rows a band at a time, background and all. begin(first, count, perBand)
    // returns where the band goes: { context, top }. done(first, count) follows each band.
    function draw(job, begin, done) {
      const { rows, colors, width, cw, ch, showChar } = job;
      const n = rows.length;
      const perBand = Math.max(1, Math.min(n, Math.floor(MAX_BAND_PIXELS / (width * ch))));
      const table = pixelTable(colors);
      let image = null;
      let pixels = null;
      for (let first = 0; first < n; first += perBand) {
        const count = Math.min(perBand, n - first);
        const band = rows.slice(first, first + count);
        const { context, top } = begin(first, count, perBand);
        if (table) {
          if (!image) {
            image = context.createImageData(width, perBand * ch);
            pixels = new Uint32Array(image.data.buffer);
          }
          fillPixels(pixels, band, table, width, cw, ch);
          context.putImageData(image, 0, top, 0, 0, width, count * ch);
        } else {
          context.fillStyle = colors.ambig;
          context.fillRect(0, top, width, count * ch);
          drawRects(context, band, colors, top, cw, ch);
        }
        if (showChar) drawChars(context, band, top, cw, ch);
        done(first, count);
      }
    }

    // Worker side. Bands of opaque colors go back as pixels, which is faster than an
    // OffscreenCanvas, and everything else as ImageBitmaps from an OffscreenCanvas.
    function serve(scope) {
      let canvasWorks = false;
      try {
        canvasWorks = !!new OffscreenCanvas(1, 1).getContext('2d');
      } catch {
        // canvasWorks stays false
      }
      scope.onmessage = event => {
        const job = event.data;
        const onCanvas = job.showChar || !pixelTable(job.colors);
        if (onCanvas && !canvasWorks) {
          scope.postMessage({ id: job.id, noCanvas: true });
          return;
        }
        let canvas = null;
        let context = null;
        if (!onCanvas) {
          context = {
            createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
            putImageData(image, x, y, sx, sy, w, h) {
              this.pixels = image.data.buffer.slice(0, w * h * 4);
            }
          };
        }
        try {
          draw(job, (first, count, perBand) => {
            if (!context) {
              canvas = new OffscreenCanvas(job.width, perBand * job.ch);
              context = canvas.getContext('2d', { alpha: false });
              if (!context) throw new Error('cannot draw a ' + canvas.width + 'x' + canvas.height + ' band');
            }
            return { context, top: 0 };
          }, (first, count) => {
            if (canvas) {
              const bitmap = canvas.transferToImageBitmap();
              scope.postMessage({ id: job.id, first, count, bitmap }, [bitmap]);
            } else {
              scope.postMessage({ id: job.id, first, count, pixels: context.pixels }, [context.pixels]);
            }
          });
          scope.postMessage({ id: job.id, done: true });
        } catch (e) {
          scope.postMessage({ id: job.id, error: String(e && e.message || e) });
        }
      };
    }

    return { draw, pixelTable, serve };
  }

  const { draw, pixelTable } = painter();

  function drawHere(job, context) {
    draw(job, first => ({ context, top: first * job.ch }), () => {});
  }

  // From about a frame's worth of drawing (~4ns a pixel, ~1us a character), a worker
  // keeps the page responsive. Below it, the worker's overhead is not worth it.
  const WORKER_MIN_PIXELS = 1 << 22;
  const WORKER_MIN_CHARS = 1 << 14;

  let worker = null; // null: not started yet; false: unavailable
  let workerCanvas = true; // false once the worker has said it has no OffscreenCanvas
  let lastId = 0;
  const jobs = new Map();

  // Bands from the worker wait to be drawn together: some browsers (WebKit) copy the
  // whole canvas when it is drawn on again in a later task. Up to this many pixels
  // wait, so memory stays bounded.
  const MAX_WAITING_PIXELS = 1 << 26;

  function drawWaiting(pending) {
    const { context, job: { width, ch } } = pending;
    pending.waiting.forEach(({ first, count, pixels, bitmap }) => {
      const top = first * ch;
      const h = count * ch;
      if (pixels) {
        context.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, h), 0, top);
      } else {
        // The band replaces what is there, rather than blending with it if translucent
        context.clearRect(0, top, width, h);
        context.drawImage(bitmap, 0, 0, width, h, 0, top, width, h);
        bitmap.close();
      }
    });
    pending.waiting = [];
    pending.waitingPixels = 0;
  }

  function finishHere(pending) {
    pending.waiting.forEach(band => band.bitmap && band.bitmap.close());
    pending.waiting = [];
    try {
      drawHere(pending.job, pending.context);
      pending.resolve();
    } catch (e) {
      pending.reject(e);
    }
  }

  // Gives up on the worker, and draws what it had left on this thread
  function abandonWorker() {
    if (worker) worker.terminate();
    worker = false;
    const left = Array.from(jobs.values());
    jobs.clear();
    left.forEach(finishHere);
  }

  function receive(event) {
    const message = event.data;
    const pending = jobs.get(message.id);
    if (!pending) return;
    const band = message.pixels || message.bitmap;
    if (band) {
      pending.waiting.push(message);
      pending.waitingPixels += pending.job.width * message.count * pending.job.ch;
      if (pending.waitingPixels < MAX_WAITING_PIXELS) return;
    } else {
      jobs.delete(message.id);
      if (message.noCanvas) workerCanvas = false;
      if (!message.done) return finishHere(pending);
    }
    try {
      drawWaiting(pending);
    } catch {
      jobs.delete(message.id);
      return finishHere(pending);
    }
    if (!band) pending.resolve();
  }

  function startWorker() {
    if (worker !== null) return worker;
    worker = false;
    if (typeof Worker !== 'function' || typeof ImageData !== 'function' ||
      typeof Blob !== 'function' || typeof URL === 'undefined' || !URL.createObjectURL) return worker;
    try {
      // Kept for the life of the page, like the worker
      const url = URL.createObjectURL(new Blob(['(' + painter + ')().serve(self);'], { type: 'text/javascript' }));
      worker = new Worker(url);
      worker.onmessage = receive;
      // Fails like this if, for one, a Content-Security-Policy forbids blob: workers
      worker.onerror = abandonWorker;
    } catch {
      worker = false;
    }
    return worker;
  }

  function workerOption(config) {
    const value = config.worker;
    if (value !== undefined && typeof value !== 'boolean') {
      throw new TypeError('alignmentViewer: config.worker must be a boolean, but got ' + String(value));
    }
    return value;
  }

  // value: config.worker, where undefined means "if the job is large"
  function useWorker(value, job) {
    if (value === false || !job.rows.length || !job.width) return false;
    // Gradients and patterns belong to this thread
    if (Object.keys(job.colors).some(key => typeof job.colors[key] !== 'string')) return false;
    if (!workerCanvas && (job.showChar || !pixelTable(job.colors))) return false;
    if (value !== true) {
      const cells = job.rows.reduce((sum, seq) => sum + seq.length, 0);
      if (job.width * job.rows.length * job.ch < WORKER_MIN_PIXELS && !(job.showChar && cells >= WORKER_MIN_CHARS)) return false;
    }
    return !!startWorker();
  }

  function drawInWorker(job, context) {
    return new Promise((resolve, reject) => {
      job.id = ++lastId;
      const pending = { job, context, resolve, reject, waiting: [], waitingPixels: 0 };
      jobs.set(job.id, pending);
      try {
        worker.postMessage(job);
      } catch {
        jobs.delete(job.id);
        finishHere(pending);
      }
    });
  }

  // What a screen reader announces, unless config.label replaces it
  function accessibleLabel(config, n, longest) {
    if (config.label !== undefined) {
      if (typeof config.label !== 'string') {
        throw new TypeError('alignmentViewer: config.label must be a string, but got ' + String(config.label));
      }
      return config.label;
    }
    return 'Sequence alignment of ' + n + (n === 1 ? ' sequence, ' : ' sequences, ') +
      longest + (longest === 1 ? ' position long' : ' positions long');
  }

  function render(seqs, config) {
    config = config || {};
    checkOptions(config);
    const rows = normalizeSequences(seqs);
    const cw = cellSize(config, 'width');
    const ch = cellSize(config, 'height');
    const colors = normalizeColors(config.colors);
    const longest = rows.reduce((max, seq) => Math.max(max, seq.length), 0);
    const { start, end } = columnRange(config, longest);
    const label = accessibleLabel(config, rows.length, longest);
    const inWorker = workerOption(config);
    const width = (end - start) * cw;
    const height = rows.length * ch;
    const unusable = () => new Error('alignmentViewer: cannot create a ' + width + 'x' + height +
      " canvas (exceeds this browser's canvas limits)");

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    if (canvas.width !== width || canvas.height !== height) throw unusable();
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label);
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw unusable();
    const resolved = resolveColors(context, colors);
    if (!width || !height) return canvas;

    if (width > 8192 || height > 8192 || width * height >= 16777216) {
      // Oversized canvases may be silently unusable, and read back nothing but zeros.
      // One pixel shows it: filling the whole canvas would take ~1ns a pixel.
      let px;
      try {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, 1, 1);
        px = context.getImageData(0, 0, 1, 1).data;
        context.clearRect(0, 0, 1, 1);
      } catch {
        throw unusable();
      }
      if (!px[0] && !px[1] && !px[2] && !px[3]) throw unusable();
    }

    const drawn = start === 0 && end >= longest ? rows : rows.map(seq => seq.slice(start, end));
    const job = { rows: drawn, colors: resolved, width, cw, ch, showChar: !!config.showChar };
    if (useWorker(inWorker, job)) return drawInWorker(job, context).then(() => canvas);
    drawHere(job, context);
    return canvas;
  }

  // The executor turns anything render() throws into a rejection
  const alignmentViewer = (seqs, config) => new Promise(resolve => resolve(render(seqs, config)));
  alignmentViewer.schemes = SCHEMES;
  return alignmentViewer;
}));
