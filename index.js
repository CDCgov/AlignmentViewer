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

  const OPTIONS = ['width', 'height', 'showChar', 'colors', 'label'];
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

  // Pixels are drawn in bands of at most this many (or one row of cells, if
  // that is larger), so memory does not grow with the number of sequences.
  const MAX_BAND_PIXELS = 1 << 22;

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

  function drawPixels(context, rows, table, width, cw, ch) {
    const ambig = table[0];
    const n = rows.length;
    const perBand = Math.max(1, Math.min(n, Math.floor(MAX_BAND_PIXELS / (width * ch))));
    const image = context.createImageData(width, perBand * ch);
    const pixels = new Uint32Array(image.data.buffer);
    for (let first = 0; first < n; first += perBand) {
      const count = Math.min(perBand, n - first);
      pixels.fill(ambig);
      for (let r = 0; r < count; r++) {
        const seq = rows[first + r];
        const start = r * ch * width;
        for (let col = 0, p = start; col < seq.length; col++) {
          const pixel = table[seq.charCodeAt(col)];
          for (const end = p + cw; p < end; p++) pixels[p] = pixel;
        }
        for (let y = 1; y < ch; y++) {
          pixels.copyWithin(start + y * width, start, start + width);
        }
      }
      context.putImageData(image, 0, first * ch, 0, 0, width, count * ch);
    }
  }

  // For colors that are not plain "#rrggbb" (translucent, wide-gamut, patterns).
  function drawRects(context, rows, colors, cw, ch) {
    Object.keys(colors).forEach(key => {
      if (key === 'ambig') return;
      context.fillStyle = colors[key];
      rows.forEach((seq, row) => {
        for (let col = 0; col < seq.length; col++) {
          if (seq[col] === key) context.fillRect(col * cw, row * ch, cw, ch);
        }
      });
    });
  }

  function drawChars(context, rows, cw, ch) {
    context.font = Math.max(1, ch - 2) + 'px monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = 'black';
    rows.forEach((seq, row) => {
      for (let col = 0; col < seq.length; col++) {
        context.fillText(seq[col], col * cw + cw / 2, row * ch + ch / 2, cw);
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
    const label = accessibleLabel(config, rows.length, longest);
    const width = longest * cw;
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

    context.fillStyle = resolved.ambig;
    context.fillRect(0, 0, width, height);
    if (width > 8192 || height > 8192 || width * height >= 16777216) {
      // Oversized canvases may be silently unusable; alpha:false means a working one reads alpha 255.
      let px;
      try {
        px = context.getImageData(0, 0, 1, 1).data;
      } catch {
        throw unusable();
      }
      if (!px[0] && !px[1] && !px[2] && !px[3]) throw unusable();
    }

    const table = pixelTable(resolved);
    if (table) drawPixels(context, rows, table, width, cw, ch);
    else drawRects(context, rows, resolved, cw, ch);
    if (config.showChar) drawChars(context, rows, cw, ch);
    return canvas;
  }

  // The executor turns anything render() throws into a rejection
  return (seqs, config) => new Promise(resolve => resolve(render(seqs, config)));
}));
