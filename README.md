# Kerfmark

[Open the live demo](https://videogameoutlaw.github.io/kerfmark/)

Kerfmark typesets LaTeX math with TeX's Appendix G rules, takes every spacing and shift from the OpenType MATH table of STIX Two Math, and writes SVG made of the font's own glyph outlines.

> Built by Claude Opus 5.5, published as an experiment.

![Sixty classic formulas rendered by Kerfmark: the quadratic formula, the Gaussian integral, Maxwell's equations, matrices, continued fractions, the Cauchy integral formula, Stirling's formula and more](docs/gallery.png)

## Features

- Strict TypeScript, no runtime dependencies. Node runs the sources directly (type stripping), and the page is built with Vite.
- Its own OpenType reader for `cmap` (formats 4 and 12), `hmtx`, `loca`/`glyf` (simple and composite TrueType outlines), the whole `MATH` table (MathConstants, italic corrections, top accent attachment, extended shapes, math kerning, and vertical and horizontal variants with glyph assemblies) and the GSUB `ssty` feature, so scripts are drawn with the font's script-size glyph forms.
- A build script turns the 1.5 MB font into an 806 KiB JSON file (281 KiB gzipped) holding only the glyphs LaTeX input can reach, plus every size variant, assembly part and script form those glyphs point to. It refuses any font file whose SHA-256 is not that of STIX Two Math 2.13, and a test checks that the committed file is exactly what the script produces from the real font.
- Layout: the four styles and their cramped forms, the eight atom classes and TeX's inter-atom spacing table, Bin-to-Ord conversion, fractions (`\frac`, `\dfrac`, `\tfrac`, `\cfrac`, `\over`, `\binom`, `\choose`), radicals with a degree, sub- and superscripts with every shift rule, primes, `\left \middle \right` with stretchy delimiters, `\big` to `\Bigg`, big operators with limits or `\nolimits`, accents including wide ones, `\overline`, `\underline`, `\overbrace`, `\underbrace`, `matrix`/`pmatrix`/`bmatrix`/`Bmatrix`/`vmatrix`/`Vmatrix`/`smallmatrix`, `array` with `l c r` columns, `cases`, `aligned`, `gathered`, `\text`, `\operatorname`, named operators, `\mathbb \mathcal \mathfrak \mathrm \mathbf \mathsf \mathtt \boldsymbol` through Unicode math alphanumerics, `\phantom`, spacing commands and `\newcommand` with up to nine arguments.
- The parser reports errors with exact source spans and recovers. An unknown command becomes a red error box in the output, and input nested more than 120 levels deep is cut off with an error instead of overflowing the stack. `\text{if $x>0$}` typesets the `$...$` part as math.
- SVG output: each glyph is one `<path>` in `<defs>` reused with `<use>`, so viewers need no font. The result carries the size, the baseline offset (`data-baseline` and the return value), an `aria-label` with the source, and optional MathML.
- A page with a live editor, a box-tree inspector that outlines the hlist, vlist or kern under the pointer, and the gallery.

## How it works

**Font.** `src/font/sfnt.ts` reads the table directory and decodes TrueType contours into relative quadratic SVG paths with y flipped. `src/font/gsub.ts` walks the GSUB feature list to the `ssty` lookups and reads their single and alternate substitutions (also behind extension lookups). `src/font/math-table.ts` follows the OpenType MATH layout: coverage tables, MathValueRecords (device tables are skipped), MathKern height bands, and MathGlyphConstruction records whose assembly parts carry connector lengths and an extender flag. At run time `MathFont` converts everything to em.

**Styles and sizes.** Every length is in em of the base size. A box in script style is drawn at `scriptPercentScaleDown` (70%) and scriptscript at 55%, and the MathConstants used for it are scaled the same way, as LuaTeX does with the font of the current style. Numerators go D→T→S→SS, denominators get the same style cramped, superscripts go to S or SS keeping crampedness, and subscripts are always cramped.

**Spacing.** A list is laid out atom by atom. Bins that follow nothing, a Bin, Op, Rel, Open or Punct, or that precede a Rel, Close or Punct become Ords (rules 5 and 6). Then the 8×8 table from the TeXbook inserts 3, 4 or 5 mu between neighbours, with the bracketed entries dropped in script styles. One mu is 1/18 em of the current size.

**Fractions.** The numerator is raised by `fractionNumerator(DisplayStyle)ShiftUp`, or further if its bottom would come closer than the gap minimum to the rule on the math axis; the denominator likewise. `\binom` and `\atop` use the stack parameters and split any shortfall in the gap between both shifts. Null delimiter space (0.12 em) pads both sides.

**Radicals.** The sign must cover the radicand plus the vertical gap plus the rule thickness. The first size variant tall enough is used, otherwise an assembly. Half of any excess goes into the gap, the sign's top meets the top of the rule, and `radicalExtraAscender` is added above. A degree is set in scriptscript style, its bottom raised by `radicalDegreeBottomRaisePercent` of the sign's height, with the kerns before and after it from the table.

**Script forms and primes.** In script and scriptscript style a character is drawn with its `ssty` alternate, the wider, sturdier form the font designs for small sizes, then scaled to 70% or 55%. A prime is a superscript, as in TeX (`f'` is `f^{\prime}`): the script form of U+2032 sits low so that the superscript shift puts it in place, runs of primes become U+2033, U+2034 and U+2057, and `f'_n` stacks the prime over the subscript.

**Scripts.** A single character starts from zero shifts; any other nucleus, operators included, starts from its height minus `superscriptBaselineDropMax` and its depth plus `subscriptBaselineDropMin`. The superscript then rises to at least `superscriptShiftUp` (or the cramped value) and keeps its bottom above `superscriptBottomMin`. A lone subscript drops to `subscriptShiftDown` and keeps its top under `subscriptTopMax`. With both, the gap between them is opened to `subSuperscriptGapMin`, and the superscript is lifted when its bottom is below `superscriptBottomMaxWithSubscript`. Letters push the superscript right by their italic correction; `\nolimits` operators pull the subscript left by it. Math kerning is sampled at the two heights where script and base meet; the larger value is used, and only when it tucks the script in.

**Operators.** In display style a big operator takes the first vertical variant at least `displayOperatorMinHeight` tall (the largest if none is) and is centred on the axis. Limits are stacked with `upper/lowerLimitGapMin` and `upper/lowerLimitBaselineRise/DropMin`, shifted by half the italic correction.

**Delimiters.** `\left` and `\right` ask for TeX's size: with `d` the larger distance of the contents from the axis, the delimiter must be at least `max(2d · 901/1000, 2d − 0.5 em)`. Variants are tried in order; past the largest, the assembly is built. `assemble` repeats the extenders the fewest times that can reach the target with minimum overlaps, then shrinks the result to the target by spreading extra overlap evenly over the joints (water filling), never beyond the shorter of the two connectors.

**Accents.** The accent's attachment point (its top accent value, or the centre of its ink) is placed over the base glyph's top accent attachment (or the centre of a compound base), and raised by however much the base is taller than `accentBaseHeight`. Wide accents and braces use horizontal variants and assemblies.

**Output.** The box tree has glyph, kern, rule, hlist (children with vertical shifts) and vlist (children at explicit offsets) nodes. The SVG renderer walks it once; `placeBoxes` gives every box its absolute rectangle, which the inspector and the tests use.

## Run

Node 22.18 or newer.

```sh
npm install
npm run dev            # the page at http://127.0.0.1:5291
npm run build          # static site in web/dist
npm test               # unit, layout-rule and snapshot tests
npm run typecheck
npm run plant-bugs     # plants 7 layout bugs one at a time, expects each to be caught
npm run test:visual    # renders the gallery in Chromium and compares with test/golden
npm run test:page      # after a build: checks the page at 375, 800, 1024 and 1280 px
npm run bench
npm run font           # regenerate src/font/stix-two-math.json from the font package
```

Use it as a library:

```ts
import { render } from 'kerfmark';
import { stixTwoMath } from 'kerfmark/stix';

const { svg, baseline, errors, mathml } = render('\\frac{a}{b}', stixTwoMath(), { fontSize: 24, mathml: true });
```

## Tests

- `test/font.test.ts` reads the real STIX Two Math file from the font package and checks header values, cmap lookups, outlines, MathConstants, italic correction, top accent, a math kern table, the parenthesis variants and assembly, and that the compact file matches a fresh extraction.
- `test/layout.test.ts` checks one rule per test with expected values computed from the MathConstants: fraction shifts and gaps, fraction styles, stack gaps, superscript shifts in normal and cramped style, sub/sup gaps, italic correction, the spacing table, Bin conversion, radical clearance and degree placement, display operators and limits, delimiter size and axis centring, assembly lengths and overlaps, accent attachment, overline and underline, array alignment, math alphanumerics, phantoms and spacing commands.
- `test/regressions.test.ts` holds one test per bug found in review (deep nesting, math inside `\text`, `\not` placement, `ssty` forms and primes, XML validity of the SVG, MathML limits and accents, symbol classes, the visual diff tolerance); each was checked to fail with its fix removed.
- `test/snapshot.test.ts` compares the box trees of 111 formulas with `test/snapshots/boxes.txt` (`UPDATE_SNAPSHOTS=1 npm test` rewrites it).
- The visual test renders 60 formulas at 28 px per em. A pixel counts as different only when no pixel within one pixel of it in the other image is within 64 of 255 in every channel (checked both ways), and image sizes may differ by one pixel, so antialiasing differences between systems are forgiven while moved strokes are not. A formula fails when more than 0.5% of its pixels differ. Since the output is paths, not text, no system fonts are involved. CI runs it on ubuntu-latest and macos-15; the goldens were made with Chromium on macOS.
- The page check fills the editor with a formula wider than the editor at 375 and 800 px and fails if it is cut off: the editor shrinks a wide formula down to 60% of its size and scrolls past that, with an always-drawn scrollbar and an edge shadow.
- The planted bugs are: text-style numerators left in text style, superscript shift ignoring cramped style, no medium space between Ord and Bin, an assembly that counts one overlap too few, accents centred instead of using the top accent attachment, radicals using the text gap in display style, and a Bin after a Rel left as Bin. Each is caught by a targeted unit test, without the snapshot test.

## Measurements

`npm run bench` on an Apple Silicon Mac under load, Node 22.23, the 60 gallery formulas 200 times each: parse + layout + SVG takes 104 µs per formula on average, 91 µs median, 208 µs at the 95th percentile. The mean SVG is 5.7 KiB.

## Limitations

- Only TrueType (`glyf`) outlines are read. Latin Modern Math and other CFF fonts would need a CFF charstring interpreter.
- Only the GSUB `ssty` feature is read. Script forms are bundled for plain italic letters, digits, Greek, operators and symbols, but not for the bold, script, fraktur, sans-serif and monospace alphabets (they would add about 130 KiB). Only the first-level form is kept, so scriptscript style uses the script form at 55%. `flac` flattened accents are not used.
- Math kerning is only used to tuck scripts in; positive kerns are ignored because they gave visibly wide gaps with STIX Two.
- Nested radicals step up quickly. This is TeX's own rule (the sign must cover radicand + gap + rule, the first variant that does is used and half the excess widens the gap), applied to STIX Two's four radical sizes, which are about 0.5 em apart; the display-style gap applies at every level because cramped display style is still display style.
- No line breaking, no `\tag`, no `\color`, no `\substack`, no `\stackrel`, no `\not` overlay positioning beyond placing U+0338 before the relation, and environments other than those listed are reported as unknown.
- The compact font is 806 KiB of JSON (281 KiB gzipped), and the page bundle is about 300 KiB gzipped. Paths are stored as SVG path text; a binary encoding would be smaller but is not done.
- `\newcommand` definitions are global (not scoped to braces), and a recursive macro stops after 2000 expansions with an error box per leftover call.
- Device tables in the MATH table are ignored.

## Licence

The code is MIT; see `LICENSE`. The glyph data in `src/font/stix-two-math.json` is derived from STIX Two Math 2.13 and is under the SIL Open Font License 1.1; see `fonts/OFL-STIXTwoMath.txt`. The STIX Fonts project publishes the font only as a GitHub release, not on a package registry, so the build takes the unmodified file from the third-party `@reductoai/portable-fonts` 0.0.5 npm package and checks its SHA-256 (`49b22767…44dfb69b`, pinned in `scripts/build-font.ts`). The other npm copies differ: the Google Fonts build is re-hinted and `@fontsource` ships WOFF2 subsets.
