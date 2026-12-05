// Regression tests for bugs found in review; each failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parser.ts';
import { render } from '../src/index.ts';
import { SYMBOLS } from '../src/symbols.ts';
import { font, glyphs, tree, find } from './helpers.ts';

test('deep nesting is reported as an error instead of overflowing the stack', () => {
  for (const src of [
    '{'.repeat(20000) + 'x' + '}'.repeat(20000),
    'x^{'.repeat(5000) + 'x' + '}'.repeat(5000),
    '\\sqrt{'.repeat(3000) + 'x' + '}'.repeat(3000),
  ]) {
    const r = render(src, font);
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0]!.message, /nested more than \d+ levels/);
  }
});

test('$...$ inside \\text is typeset as math in text style', () => {
  const { nodes, errors } = parse('\\text{if $\\frac{a}{b}>0$}');
  assert.deepEqual(errors, []);
  const g = nodes[0]!;
  assert.ok(g.type === 'group' && g.body[0]!.type === 'text' && g.body[1]!.type === 'group');
  // the fraction inside is in text style (numerator at script size), not display
  const num = find(tree('\\text{if $\\frac{a}{b}$}'), 'numerator');
  assert.equal(glyphs(num.box)[0]!.scale, font.c.scriptPercentScaleDown / 100);
  assert.ok(!glyphs(tree('\\text{$x$}')).some((g) => g.cp === 0x24), 'no dollar glyphs');
});

test('an unterminated environment leaves the closing brace to its group', () => {
  const { errors } = parse('{\\begin{matrix} a } + b');
  assert.deepEqual(errors.map((e) => e.message), ['missing \\end{matrix}']);
});

test('\\Im is the black-letter I, \\star is binary and \\colon is punctuation', () => {
  assert.equal(SYMBOLS['Im']![0], 0x2111);
  assert.equal(SYMBOLS['star']![1], 'bin');
  assert.equal(SYMBOLS['colon']![1], 'punct');
});

test('\\not centres the overlay on the relation that follows it', () => {
  const t = tree('a \\not= b');
  const all = glyphs(t);
  const eq = all.find((g) => g.cp === 0x3d)!;
  const slash = all.find((g) => g.cp === 0x338)!;
  const ge = font.glyph(eq.gid), gs = font.glyph(slash.gid);
  const eqMid = eq.x + (ge.xMin + ge.xMax) / 2;
  const slashMid = slash.x + (gs.xMin + gs.xMax) / 2;
  assert.ok(Math.abs(eqMid - slashMid) < 0.05, `slash centre ${slashMid} vs = centre ${eqMid}`);
});

test('scripts use the font ssty forms and primes are superscripts', () => {
  const x = font.glyphId(0x1d465)!;
  const sup = glyphs(tree('a^x')).find((g) => g.scale < 1)!;
  assert.equal(sup.gid, font.scriptForm(x, 1));
  assert.notEqual(sup.gid, x);
  // f'_n: the prime and the subscript start at the same x, stacked
  const t = glyphs(tree("f'_n"));
  const prime = t.find((g) => g.cp === 0x2032)!;
  const n = t.find((g) => g.cp === 0x1d45b)!;
  assert.equal(prime.scale, font.c.scriptPercentScaleDown / 100);
  assert.ok(prime.y > 0 && n.y < 0);
  assert.ok(n.x < prime.x, `subscript at ${n.x} must sit under the prime at ${prime.x}, not after it`);
  // three primes become one U+2034
  assert.ok(glyphs(tree("h'''")).some((g) => g.cp === 0x2034));
});

test('SVG output is well-formed XML even for control characters and negative widths', () => {
  const r = render('a\u0001b\ud800', font);
  assert.ok(!/[\u0001\ud800]/.test(r.svg));
  const neg = render('\\!\\!\\!\\!\\!\\!\\!\\!\\!\\!', font).svg;
  const vb = /viewBox="([^"]+)"/.exec(neg)![1]!.split(' ').map(Number);
  assert.ok(vb[2]! > 0 && vb[3]! > 0, `viewBox ${vb.join(' ')}`);
  assert.ok(!/width="-/.test(neg));
});

test('MathML uses munderover for limits, spacing accents and mstyle', () => {
  const ml = (s: string) => render(s, font, { mathml: true }).mathml!;
  assert.match(ml('\\sum_{i=1}^n i'), /<munderover><mo largeop="true" movablelimits="true">∑<\/mo>/);
  assert.match(ml('\\int_0^1 x'), /<msubsup><mo largeop="true">∫/);
  assert.match(ml('\\int\\limits_0^1 x'), /<munderover><mo largeop="true" movablelimits="false">∫/);
  assert.match(ml('\\overbrace{a}^{n}'), /^<math[^>]*><mover><mover accent="true">/);
  assert.match(ml('\\hat{x}'), /<mo stretchy="false">\^<\/mo>/);
  assert.match(ml('a \\textstyle b'), /<mstyle displaystyle="false" scriptlevel="0"><mi>𝑏<\/mi><\/mstyle>/);
  assert.match(ml('a \\not= b'), /<mo>=&#x338;<\/mo>/);
});

test('the visual diff forgives antialiasing but not moved strokes', async () => {
  const { diffFraction } = await import('../scripts/png.ts');
  const img = (bar: (x: number) => number) => {
    const width = 40, height = 10, rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const v = bar(x), i = (y * width + x) * 4;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = v; rgba[i + 3] = 255;
    }
    return { width, height, rgba };
  };
  const sharp = img((x) => (x >= 10 && x < 14 ? 0 : 255));
  const soft = img((x) => (x === 9 ? 40 : x === 13 ? 200 : x >= 10 && x < 14 ? 0 : 255)); // edges rasterised one pixel apart
  const moved = img((x) => (x >= 16 && x < 20 ? 0 : 255));
  assert.equal(diffFraction(sharp, soft, 64), 0);
  assert.ok(diffFraction(sharp, moved, 64) > 0.1);
});
