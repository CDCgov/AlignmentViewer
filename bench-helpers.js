// Random sequences, as an alignment of n rows by k columns.
export function generateSequences(n, k, bases = 'ACGT-') {
  return Array.from({ length: n }, (_, id) => ({
    id,
    seq: Array.from({ length: k }, () => bases[Math.floor(Math.random() * bases.length)]).join(''),
  }));
}

// Waits for queued drawing to happen: canvas commands may otherwise be deferred.
export function flush(canvas) {
  canvas.getContext('2d').getImageData(0, 0, 1, 1);
}
