// Runs in real browsers (npm run bench): a stubbed canvas would not measure drawing.
import { test } from 'vitest';
import { generateSequences, flush } from './bench-helpers.js';
import './index.js'; // UMD: sets the global

// Sequence count x length, at a cell size in pixels
const CASES = [
  { n: 10, k: 256, size: 1 },
  { n: 100, k: 1024, size: 1 },
  { n: 1000, k: 2048, size: 1 },
  { n: 100, k: 29903, size: 1 },
  { n: 200, k: 1000, size: 10 },
];

// Total time, here and in a worker. A worker takes longer, but keeps the page responsive.
for (const { n, k, size } of CASES) {
  for (const worker of [false, true]) {
    test(`${n} x ${k} at ${size}px, worker: ${worker}`, async ({ bench }) => {
      const seqs = generateSequences(n, k); // not timed
      await globalThis.alignmentViewer(['A'], { worker }); // start the worker, untimed
      await bench('alignmentViewer', async () => {
        flush(await globalThis.alignmentViewer(seqs, { width: size, height: size, worker }));
      }).run();
    });
  }
}
