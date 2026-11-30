/**
 * Draws an alignment on a new canvas, in a worker if it is large. Rejects if an argument
 * is invalid, or if the canvas would exceed the browser's size limits.
 */
declare function alignmentViewer(
  seqs: readonly alignmentViewer.Sequence[],
  config?: alignmentViewer.Config | null
): Promise<HTMLCanvasElement>;

declare namespace alignmentViewer {
  /** A sequence, or any object that has one. Other properties are ignored. */
  type Sequence =
    | string
    | { readonly seq: string }
    | { readonly seq: string; readonly [property: string]: unknown };

  interface Config {
    /** Width of each cell, in pixels. Rounded up to a whole pixel. Default: 1. */
    width?: number | string;
    /** Height of each cell, in pixels. Rounded up to a whole pixel. Default: 1. */
    height?: number | string;
    /** Draw each character in its cell. Slow for large alignments. Default: false. */
    showChar?: boolean;
    /**
     * Cell colors by character (either case), merged over the defaults. `ambig` is
     * the color of every character that has no color of its own. Other keys longer
     * than one character are ignored, with a console warning.
     */
    colors?: { readonly [character: string]: string | CanvasGradient | CanvasPattern | undefined } | null;
    /**
     * Accessible name for the canvas, which has `role="img"`. Default: the number of
     * sequences and the longest length, e.g. "Sequence alignment of 4 sequences, 20 positions long".
     */
    label?: string;
    /**
     * Draw in a Web Worker, so the page stays responsive. Default: only for about 4 million
     * pixels or more, or 16,384 characters or more with `showChar`. Wherever a worker cannot
     * be used, the alignment is drawn on the page's thread instead.
     */
    worker?: boolean;
  }
}

export = alignmentViewer;
export as namespace alignmentViewer;
