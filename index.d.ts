/**
 * Draws an alignment on a new canvas, in a worker if it is large. Rejects if an argument
 * is invalid, or if the canvas would exceed the browser's size limits.
 */
declare function alignmentViewer(
  seqs: readonly alignmentViewer.Sequence[],
  config?: alignmentViewer.Config | null
): Promise<HTMLCanvasElement>;

declare namespace alignmentViewer {
  /** Colors by character, to pass as `config.colors`. */
  type Scheme = { readonly [character: string]: string };

  /**
   * Ready-made colors to pass as `config.colors`. Frozen; spread one to change it.
   * `colorblind` is for nucleotides; the others are for amino acids.
   */
  const schemes: {
    readonly colorblind: Scheme;
    readonly taylor: Scheme;
    readonly clustal: Scheme;
    readonly zappo: Scheme;
    readonly hydrophobicity: Scheme;
  };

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
    /**
     * First column to draw, 0-based. With `end`, draws part of the alignment, e.g. to split
     * one that exceeds the browser's canvas size limits across several canvases. Default: 0.
     */
    start?: number | string;
    /**
     * Column after the last one to draw (exclusive), at least `start`. The canvas is
     * `(end - start) * ceil(width)` pixels wide. Default: the longest sequence's length.
     */
    end?: number | string;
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
