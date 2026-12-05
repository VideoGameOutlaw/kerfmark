import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSfnt, contoursToPath, FontFormatError } from '../src/font/sfnt.ts';
import { parseMathTable } from '../src/font/math-table.ts';
import { extract, readFont } from '../scripts/build-font.ts';

const bytes = readFont();
const sfnt = parseSfnt(bytes);
const math = parseMathTable(sfnt.view, sfnt.tables.get('MATH')!.offset);

test('reads the sfnt header, cmap and metrics of STIX Two Math', () => {
  assert.equal(sfnt.unitsPerEm, 1000);
  assert.equal(sfnt.numGlyphs, 6760);
  const A = sfnt.cmap.get(0x41)!;
  assert.ok(A > 0);
  assert.equal(sfnt.advance(A), 718);
  assert.deepEqual(sfnt.bbox(A), { xMin: 3, yMin: 0, xMax: 714, yMax: 662 });
  // format 12 subtable reaches the astral math alphanumerics
  assert.ok(sfnt.cmap.has(0x1d44e));
  assert.ok(sfnt.cmap.has(0x1d538));
});

test('glyph outlines become closed SVG paths that start with a move', () => {
  const path = contoursToPath(sfnt.contours(sfnt.cmap.get(0x41)!));
  assert.match(path, /^m714 0l/);
  assert.equal(path.split('z').length - 1, 2, 'A has an outer contour and a counter');
});

test('MathConstants match the values in the font', () => {
  const k = math.constants;
  assert.equal(k.scriptPercentScaleDown, 70);
  assert.equal(k.scriptScriptPercentScaleDown, 55);
  assert.equal(k.axisHeight, 258);
  assert.equal(k.fractionRuleThickness, 68);
  assert.equal(k.fractionNumeratorDisplayStyleShiftUp, 640);
  assert.equal(k.radicalDisplayStyleVerticalGap, 170);
  assert.equal(k.radicalDegreeBottomRaisePercent, 55);
  assert.equal(k.displayOperatorMinHeight, 1800);
  assert.equal(math.minConnectorOverlap, 100);
});

test('MathGlyphInfo and MathVariants are read', () => {
  const a = sfnt.cmap.get(0x1d44e)!;
  assert.equal(math.topAccent.get(a), 340);
  const f = sfnt.cmap.get(0x1d453)!;
  assert.equal(math.italics.get(f), 20);
  assert.deepEqual(math.kerns.get(f)?.bottomRight, { heights: [156, 283], kerns: [-199, -148, 16] });
  const paren = math.vertical.get(sfnt.cmap.get(0x28)!)!;
  assert.equal(paren.variants.length, 13);
  assert.equal(paren.variants[0]!.advance, 933);
  assert.deepEqual(paren.assembly!.parts.map((p) => p.extender), [false, true, false]);
  const brace = math.horizontal.get(sfnt.cmap.get(0x23de)!);
  assert.ok(brace?.assembly, 'over-brace has a horizontal assembly');
  assert.ok(math.extendedShapes.size > 0);
});

test('rejects files that are not fonts', () => {
  assert.throws(() => parseSfnt(new Uint8Array(64)), FontFormatError);
});

test('the committed compact font file is what the build script produces', () => {
  const fresh = JSON.stringify(extract(bytes));
  const committed = readFileSync(new URL('../src/font/stix-two-math.json', import.meta.url), 'utf8').trim();
  assert.equal(fresh, committed);
});
