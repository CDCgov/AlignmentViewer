# AlignmentViewer

Alignment Viewer is a simple, dependency-free widget to visualize multiple genome sequences.

This repository was created for use by CDC programs to collaborate on public health surveillance related projects in support of the CDC Surveillance Strategy.  Github is not hosted by the CDC, but is used by CDC and its partners to share information and collaborate on software.

## Demo

```{javascript}
const sequences = [
  'ACTGACTAGCTAGCTAACTG',
  'GCATCGTAGCTAGCTACGAT',
  'CATCGATCGTACGTACGTAG',
  'ATCGATCGATCGTACGATCG'
];
alignmentViewer(sequences, { width: 10, height: 10 }).then(function(canvas){
  document.body.appendChild(canvas);
});
```
![sampleOutput](https://raw.githubusercontent.com/CDCgov/AlignmentViewer/master/demo/demo.png)

See [the Source Code](https://github.com/cdcgov/AlignmentViewer/blob/master/demo/index.html) of [the Demo](https://cdcgov.github.io/AlignmentViewer/demo) for a slightly fleshier [live version](https://cdcgov.github.io/AlignmentViewer/demo). Also, check out [the benchmarking test](https://cdcgov.github.io/AlignmentViewer/benchmark/index.html).

## Syntax

`alignmentViewer(seqs, config)` where:
* `seqs` - an array of sequences. Each is a string, or an object with a string `seq` property (e.g. `{ id: 'derice', seq: 'ACTG...' }`). Other properties such as `id` are ignored. The objects are not modified. Sequences are drawn case-insensitively, so lowercase works.
* `config` - OPTIONAL, an object containing any of the following attributes:
* `config.width` - OPTIONAL, the width (in pixels) _of each cell_. Please note that this is not the width of the output figure. Defaults to 1. Fractional values are rounded up to whole pixels.
* `config.height` - OPTIONAL, the height (in pixels) _of each cell_. Please note that this is not the height of the output figure. Defaults to 1. Fractional values are rounded up to whole pixels.
* `config.start` and `config.end` - OPTIONAL, the range of columns to draw: 0-based, `start` included and `end` excluded. They default to 0 and the length of the longest sequence, so the whole alignment is drawn. The canvas is then `end - start` cells wide. Use them to split an alignment that is too long for one canvas across several, or to draw only the part of it in view.
* `config.showChar` - OPTIONAL, should the character be rendered in the cell? Defaults to false. Use with caution, significantly slows down rendering.
* `config.colors` - OPTIONAL, an object mapping from the nucleotide to the color of the corresponding cell in the output image. Colors you pass are merged over the defaults below. Single-character keys match either case, so `a` and `A` both color `A`. Values are any CSS color; opaque colors draw fastest. Any character without a color is drawn in the `ambig` color. Gaps (`-`) have a color of their own, so they look different from ambiguous bases such as `N`, and `U` (RNA) is colored like `T`. Defaults:
```
{
  'A': '#ccff00',
  'C': '#ffff00',
  'G': '#ff9900',
  'T': '#ff6600',
  'U': '#ff6600',
  '-': '#cccccc',
  'ambig': '#ffffff'
}
```
* `config.label` - OPTIONAL, the accessible name of the canvas, which has `role="img"` so screen readers can announce it. Defaults to the number of sequences and the longest length, e.g. "Sequence alignment of 4 sequences, 20 positions long".
* `config.worker` - OPTIONAL, whether to draw in a [Web Worker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API), so the page stays responsive while a large alignment is drawn. By default, a worker is used for alignments of about 4 million pixels or more, or 16,384 characters or more with `showChar`, where drawing on the page's own thread would take longer than a frame. `true` uses a worker whatever the size, and `false` never does. See [Drawing in a worker](#drawing-in-a-worker).

Options the function does not recognize (such as `showID`, which was removed) are ignored with a console warning, once per page.

### Drawing in a worker

The worker draws the alignment a band of rows at a time and sends each band back to be put on the canvas, so the promise still resolves with an ordinary `<canvas>` that you can draw on or export (e.g. with `toBlob`). The library starts the worker the first time it needs one, from a `blob:` URL, and keeps it for the life of the page.

Whatever prevents a worker, the alignment is drawn on the page's thread instead, with the same result. This includes browsers without workers, a [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP) that does not allow `blob:` in `worker-src`, and colors that are gradients or patterns. Translucent colors and `showChar` also need [`OffscreenCanvas`](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas) in the worker.

Some work stays on the page's thread: preparing the sequences, sending them to the worker, and putting the bands on the canvas, which is done all at once to avoid repeated copies of the canvas in some browsers. For the largest alignments, this can still take on the order of 100ms. In a worker, the bands of an alignment wait in memory until they are put on the canvas, which takes up to 256MB more than drawing on the page's thread.

The canvas is the longest sequence length (or `end - start`, with a column range) times the (rounded-up) cell width, by the number of sequences times the (rounded-up) cell height. The function returns a Promise for the canvas element. It rejects with a TypeError if an argument is invalid (such as a cell size that is not a positive number, an unknown color, or a `label` that is not a string), and with an Error if the requested canvas exceeds the browser's canvas size limits, so for very long sequences use a smaller `width`, or draw them in column ranges with `start` and `end`. An empty array gives an empty canvas. TypeScript definitions are included.

### Color schemes

`alignmentViewer.schemes` has ready-made colors to pass as `config.colors`:

```javascript
alignmentViewer(proteins, { colors: alignmentViewer.schemes.taylor });
// Spread a scheme to change some of its colors
alignmentViewer(proteins, { colors: { ...alignmentViewer.schemes.zappo, X: '#000000' } });
```

* `colorblind` - nucleotides in [Okabe-Ito](https://jfly.uni-koeln.de/color/) colors, which stay distinct for people with red-green or blue-yellow color blindness. The default colors do not: with protanopia, `A` and `C` look almost the same.
* `taylor` - amino acids, after [Taylor (1997)](https://doi.org/10.1093/protein/10.7.743). The default nucleotide colors come from this scheme.
* `clustal` - amino acids in Clustal X's colors. Clustal X also leaves residues white when their column is not conserved enough. This scheme does not, and colors every residue.
* `zappo` - amino acids by physicochemical property.
* `hydrophobicity` - amino acids on the Kyte-Doolittle scale, from red (most hydrophobic) to blue (most hydrophilic).

The protein values follow [Jalview](https://www.jalview.org/help/html/colourSchemes/), as published in [BioJS msa-colorschemes](https://github.com/wilzbach/msa-colorschemes) (Apache-2.0). Like any `config.colors`, schemes are merged over the defaults, so gaps and characters they leave out keep the default colors. The protein schemes make `U` white, so it does not take `T`'s color from the nucleotide defaults. The schemes are frozen; spread one to change it.

Fun fact: It's actually alphabet-agnostic, so you can map any character to a color and see it, for any alphabet the schemes do not cover.

## Isn't this what [MSAViewer](http://msa.biojs.net/) is for?

Yup.

## So why build another?

MSAViewer is [an awesome App](http://msa.biojs.net/app/). However, it's a difficult widget. What I mean is, it works great on pages where it's the only thing happening. But it has some annoying behaviors. For example, it imports [underscore](http://underscorejs.org). While this is fine and common, [it overwrites `window._`](https://github.com/wilzbach/msa/issues/236), which is a huge annoyance when you're using, say [lodash](https://lodash.com/).

A big cause of this is the simple fact that MSAViewer _does too much_. I want a widget that can visualize sequences to judge their alignments at a glance. To accomplish this, I _don't_ need: Fasta importing and exporting (from URLs OR Local files), Consensus Computation, Motif searching, Sorting, filtering, etc. I mean, all of these are cool features, but they should be *more available to the programmer than they are to the user*. MSAViewer is based on sort-of the opposite principle. It's surprisingly difficult to customize which of these features are made available to the user within MSAViewer. That's how it became a great app, but a terrible widget.

## OK, so what *does* this do?

It draws large numbers of enormous sequences [blisteringly fast](https://cdcgov.github.io/AlignmentViewer/benchmark/) using HTML5's [Canvas API](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API). The API is [promise](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Using_promises)-based, and large alignments are drawn in a [worker](#drawing-in-a-worker), so they do not freeze the page while they render.

## Anything else?

Not really, but down the road, I may add some complementary visual elements like sequence logos or gap weights. If you need that stuff, [please let me know](https://github.com/AABoyles/AlignmentViewer/issues/new). Until you do, they're a distant second priority.

[sampleOutput]:data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMgAAAAoCAYAAAC7HLUcAAACO0lEQVR4Xu2d7U3EMBBENyVAV7QARYRSkiKOFujqKCEIR+KXNxpk6zI4735bOjPZ59kPX5iW+7KF8Jmf3oVVETFpy+KmrVtfFmlh7/2td/F7P0VdXqU/Q9ZvlP2JqkTv56vG3wQg9Uc0SgDO5gADSKYADlJXRnTgUQAGEADZFSDFUlmoriPFSuSjBhk7BVSpARAA2RUgxcJBigLUINQgqn1E0MXKtCLFIsX6UYAUixSLFOvAUQAEQADEEZDtFtIkXW1Trl/iBPpZnEBru4v4EBPaN23dKHMG90Gh7Azi85VTcjH+JgAZO8cHkPrznQEkcQocpC7MWYNM9Y4fDpIENClWVZhhUkAAabM4sUKiBknOF1KstvijBsm6Z1x3f8wgEwdpIxgHGbyJACAAUhQ4qwg2/z0Ibd4sNxbbbDgIDlIUoItFF6socLHbvP4OsmlntPuEvPcEVVNFP9mi9/ylc+5+uf2Jqee0AUjdutznLwDykPkQgGRXswCkLQDdAcZBBu+euQeg+/4ABED+0v2hBknmotQg/7R75n5Cu+8PB8FBcJCswIxQ76hRpFOk7wpcrQ2Ng+AgOAgO8qsAg8IkGMQrGjhIUqTLL68+6e6Ue+C778898N3109/uDiD1wZn67xlO0g9A2pwVQLI0VUxN3E9AAAGQooD6lorelxABpC0A3fXDQXCQooD8EojOA0AAGTwA3R8wKVabw+EggwMMIABCDZLPw+wn5O4OjIPgINQgBwcMgAAIgBwA8g1c/Ftcy+TYYAAAAABJRU5ErkJggg==

## Public Domain
This repository constitutes a work of the United States Government and is not
subject to domestic copyright protection under 17 USC § 105. This repository is in
the public domain within the United States, and copyright and related rights in
the work worldwide are waived through the [CC0 1.0 Universal public domain dedication](https://creativecommons.org/publicdomain/zero/1.0/).
All contributions to this repository will be released under the CC0 dedication. By
submitting a pull request you are agreeing to comply with this waiver of
copyright interest.

## License
The repository utilizes code licensed under the terms of the Apache Software
License and therefore is licensed under ASL v2 or later.

This source code in this repository is free: you can redistribute it and/or modify it under
the terms of the Apache Software License version 2, or (at your option) any
later version.

This soruce code in this repository is distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
PARTICULAR PURPOSE. See the Apache Software License for more details.

You should have received a copy of the Apache Software License along with this
program. If not, see http://www.apache.org/licenses/LICENSE-2.0.html

The source code forked from other open source projects will inherit its license.


## Privacy
This repository contains only non-sensitive, publicly available data and
information. All material and community participation is covered by the
Surveillance Platform [Disclaimer](https://github.com/CDCgov/template/blob/master/DISCLAIMER.md)
and [Code of Conduct](https://github.com/CDCgov/template/blob/master/code-of-conduct.md).
For more information about CDC's privacy policy, please visit [http://www.cdc.gov/privacy.html](http://www.cdc.gov/privacy.html).

## Contributing
Anyone is encouraged to contribute to the repository by [forking](https://help.github.com/articles/fork-a-repo)
and submitting a pull request. (If you are new to GitHub, you might start with a
[basic tutorial](https://help.github.com/articles/set-up-git).) By contributing
to this project, you grant a world-wide, royalty-free, perpetual, irrevocable,
non-exclusive, transferable license to all users under the terms of the
[Apache Software License v2](http://www.apache.org/licenses/LICENSE-2.0.html) or
later.

All comments, messages, pull requests, and other submissions received through
CDC including this GitHub page are subject to the [Presidential Records Act](http://www.archives.gov/about/laws/presidential-records.html)
and may be archived. Learn more at [http://www.cdc.gov/other/privacy.html](http://www.cdc.gov/other/privacy.html).

## Records
This repository is not a source of government records, but is a copy to increase
collaboration and collaborative potential. All government records will be
published through the [CDC web site](http://www.cdc.gov).

## Notices
Please refer to [CDC's Template Repository](https://github.com/CDCgov/template)
for more information about [contributing to this repository](https://github.com/CDCgov/template/blob/master/CONTRIBUTING.md),
[public domain notices and disclaimers](https://github.com/CDCgov/template/blob/master/DISCLAIMER.md),
and [code of conduct](https://github.com/CDCgov/template/blob/master/code-of-conduct.md).
