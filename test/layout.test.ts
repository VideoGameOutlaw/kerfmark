// Each test checks one Appendix G rule against numbers derived from the
// font's MathConstants (STIX Two Math, 1000 units per em).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { c, font, find, findAll, glyphs, tree, walk } from './helpers.ts';
import { assemble, verticalGlyph } from '../src/layout/stretch.ts';
import { interAtomSpace, resolveBins, delimiterSize } from '../src/layout/layout.ts';
import type { Box } from '../src/box.ts';

const close = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} expected ${b}, got ${a}`);
const glyphOf = (root: Box, cp: number) => {
  const g = glyphs(root).find((x) => x.cp === cp);
  if (!g) throw new Error(`no glyph U+${cp.toString(16)}`);
  return g;
};

test('constants are converted to em', () => {
  close(c.axisHeight, 0.258);
  close(c.fractionRuleThickness, 0.068);
});

test('display fraction: numerator and denominator shifts from MathConstants', () => {
  const t = tree('\\frac{x}{y}');
  const num = find(t, 'numerator');
  const den = find(t, 'denominator');
  const numBox = num.box;
  const expectUp = Math.max(c.fractionNumeratorDisplayStyleShiftUp, c.axisHeight + c.fractionRuleThickness / 2 + c.fractionNumDisplayStyleGapMin + numBox.depth);
  close(num.y, expectUp, 'numerator shift');
  const expectDown = Math.max(c.fractionDenominatorDisplayStyleShiftDown, den.box.height - (c.axisHeight - c.fractionRuleThickness / 2 - c.fractionDenomDisplayStyleGapMin));
  close(den.y, -expectDown, 'denominator shift');
  const r = find(t, 'fraction-rule');
  close(r.y, c.axisHeight, 'rule centred on the axis');
  close(r.box.height + r.box.depth, c.fractionRuleThickness);
});

test('a tall numerator is pushed up to keep the minimum gap', () => {
  const t = tree('\\frac{\\frac{a}{b}}{c}');
  const num = findAll(t, 'numerator')[0]!;
  const gap = num.y - num.box.depth - (c.axisHeight + c.fractionRuleThickness / 2);
  assert.ok(gap >= c.fractionNumDisplayStyleGapMin - 1e-9);
  assert.ok(num.y > c.fractionNumeratorDisplayStyleShiftUp);
});

test('fraction styles: D gives T numerators, T gives S numerators', () => {
  close(glyphOf(tree('\\frac{a}{b}'), 0x1d44e).scale, 1, 'display numerator is text size');
  close(glyphOf(tree('\\frac{a}{b}', false), 0x1d44e).scale, 0.7, 'text-style numerator is script size');
  close(glyphOf(tree('\\frac{a}{b}', false), 0x1d44f).scale, 0.7, 'text-style denominator is script size');
  close(glyphOf(tree('\\frac{\\frac{a}{b}}{c}', false), 0x1d44e).scale, 0.55, 'nested: scriptscript');
  // text-style fraction constants are the non-display ones, scaled
  const t = tree('\\frac{x}{y}', false);
  close(find(t, 'numerator').y, Math.max(c.fractionNumeratorShiftUp, c.axisHeight + c.fractionRuleThickness / 2 + c.fractionNumeratorGapMin + find(t, 'numerator').box.depth));
});

test('\\binom uses the stack parameters and no rule', () => {
  const t = tree('\\binom{n}{k}');
  assert.equal(findAll(t, 'fraction-rule').length, 0);
  const num = find(t, 'numerator'), den = find(t, 'denominator');
  const clearance = num.y - num.box.depth - (den.box.height + den.y);
  assert.ok(clearance >= c.stackDisplayStyleGapMin - 1e-9);
  assert.ok(num.y >= c.stackTopDisplayStyleShiftUp - 1e-9);
  assert.ok(glyphs(t).some((g) => g.cp === 0x28) && glyphs(t).some((g) => g.cp === 0x29));
});

test('superscript shift: normal, cramped and with a deep superscript', () => {
  const sup = (src: string, display = true) => find(tree(src, display), 'superscript').y;
  close(sup('x^2'), c.superscriptShiftUp);
  close(sup('\\sqrt{x^2}'), c.superscriptShiftUpCramped, 'radicands are cramped');
  const fr = tree('\\frac{1}{x^2}');
  close(find(fr, 'superscript').y - find(fr, 'denominator').y, c.superscriptShiftUpCramped, 'denominators are cramped');
  const deep = find(tree('x^{y_{j}}'), 'superscript');
  close(deep.y, Math.max(c.superscriptShiftUp, deep.box.depth + c.superscriptBottomMin * 1));
});

test('subscript shift alone and the sub/sup gap rule', () => {
  const t = tree('x_1');
  const sub = find(t, 'subscript');
  close(sub.y, -Math.max(c.subscriptShiftDown, sub.box.height - c.subscriptTopMax));
  const both = tree('x_{i}^{2}');
  const s1 = find(both, 'superscript'), s2 = find(both, 'subscript');
  const gap = (s1.y - s1.box.depth) - (s2.y + s2.box.height);
  assert.ok(gap >= c.subSuperscriptGapMin - 1e-9, `gap ${gap}`);
  close(find(both, 'space-after-script').box.width, c.spaceAfterScript);
});

test('superscript goes right of the italic correction of the base letter', () => {
  const t = tree('f^2');
  const f = glyphOf(t, 0x1d453);
  const sup = find(t, 'superscript');
  close(sup.x - f.x, font.glyph(f.gid).advance + font.glyph(f.gid).italic);
});

test('scripts on a box use the baseline drop rules', () => {
  const t = tree('{\\frac{a}{b}}^2');
  const base = find(t, 'frac');
  const sup = find(t, 'superscript');
  assert.ok(sup.y >= base.box.height - c.superscriptBaselineDropMax - 1e-9);
});

test('inter-atom spacing table', () => {
  assert.equal(interAtomSpace('ord', 'bin', 'D'), 4);
  assert.equal(interAtomSpace('bin', 'ord', 'T'), 4);
  assert.equal(interAtomSpace('ord', 'rel', 'D'), 5);
  assert.equal(interAtomSpace('ord', 'op', 'S'), 3, 'thin space before an operator survives script style');
  assert.equal(interAtomSpace('ord', 'bin', 'S'), 0);
  assert.equal(interAtomSpace('open', 'ord', 'D'), 0);
  assert.equal(interAtomSpace('punct', 'ord', 'T'), 3);
  assert.equal(interAtomSpace('inner', 'op', 'S'), 3);
  const t = tree('a+b');
  const k = find(t, 'space:ord-bin');
  close(k.box.width, 4 / 18);
  assert.equal(findAll(tree('x^{a+b}'), 'space:ord-bin').length, 0, 'no medium space in script style');
});

test('a Bin with nothing binary around it becomes Ord', () => {
  assert.deepEqual(resolveBins(['bin', 'ord']), ['ord', 'ord']);
  assert.deepEqual(resolveBins(['ord', 'rel', 'bin', 'ord']), ['ord', 'rel', 'ord', 'ord']);
  assert.deepEqual(resolveBins(['ord', 'bin', 'close']), ['ord', 'ord', 'close']);
  assert.equal(findAll(tree('-x'), 'space:ord-ord').length + findAll(tree('-x'), 'space:bin-ord').length, 0);
});

test('radical: gap, rule thickness and extra ascender', () => {
  for (const [src, display] of [['\\sqrt{x}', true], ['\\sqrt{x}', false]] as const) {
    const t = tree(src, display);
    const body = find(t, 'radicand');
    const r = find(t, 'radical-rule');
    const gap = r.y - body.box.height;
    const min = display ? c.radicalDisplayStyleVerticalGap : c.radicalVerticalGap;
    // TeX rule 11: the clearance grows by half of any excess in the chosen sign
    const signG = font.glyph(glyphOf(t, 0x221a).gid);
    const excess = signG.height + signG.depth - (body.box.height + body.box.depth + min + c.radicalRuleThickness);
    close(gap, min + Math.max(0, excess) / 2, 'radical clearance');
    close(r.box.height, c.radicalRuleThickness);
    close(find(t, 'radical-body').box.height, r.y + c.radicalRuleThickness + c.radicalExtraAscender);
    // the sign's top meets the top of the rule
    const sign = glyphOf(t, 0x221a);
    close(sign.y + font.glyph(sign.gid).height, r.y + c.radicalRuleThickness);
  }
});

test('radical degree is raised by the bottom-raise percentage', () => {
  const t = tree('\\sqrt[3]{x}');
  const deg = find(t, 'degree');
  const sign = glyphOf(t, 0x221a);
  const g = font.glyph(sign.gid);
  const total = g.height + g.depth;
  close(deg.y - deg.box.depth, sign.y - g.depth + (c.radicalDegreeBottomRaisePercent / 100) * total);
  close(find(t, 'kern-before-degree').box.width, c.radicalKernBeforeDegree);
  close(glyphOf(t, 0x33).scale, 0.55, 'degree in scriptscript style');
});

test('big operators: display variant and limits', () => {
  const t = tree('\\sum_{i=1}^{n} i');
  const op = glyphs(t).find((g) => g.cp === 0x2211)!;
  const g = font.glyph(op.gid);
  // the first variant at least displayOperatorMinHeight tall, else the largest
  const variants = font.construction(font.glyphId(0x2211)!, true)!.variants;
  const want = variants.find((v) => v.advance / 1000 >= c.displayOperatorMinHeight) ?? variants.at(-1)!;
  assert.equal(op.gid, want.gid, 'display size variant');
  assert.notEqual(op.gid, font.glyphId(0x2211), 'not the text-size glyph');
  close(op.y + (g.height - g.depth) / 2, c.axisHeight, 'centred on the axis');
  const sup = find(t, 'superscript'), sub = find(t, 'subscript');
  const lim = find(t, 'limits');
  const base = find(t, 'axis-centered');
  const upGap = sup.y - sup.box.depth - (base.box.height + (base.y - lim.y));
  assert.ok(upGap >= c.upperLimitGapMin - 1e-9);
  const loGap = (base.y - lim.y) - base.box.depth - (sub.y + sub.box.height - lim.y);
  assert.ok(loGap >= c.lowerLimitGapMin - 1e-9);
  // text style: no limits, scripts at the side
  assert.equal(findAll(tree('\\sum_{i=1}^{n} i', false), 'limits').length, 0);
  assert.equal(findAll(tree('\\int\\limits_0^1 x'), 'limits').length, 1);
  assert.equal(findAll(tree('\\sum\\nolimits_0^1 x'), 'limits').length, 0);
});

test('stretchy delimiters cover TeX\'s required size and sit on the axis', () => {
  const t = tree('\\left( \\frac{\\frac{a}{b}}{\\frac{c}{d}} \\right)');
  const inner = find(t, 'delimited').box;
  const need = delimiterSize(inner.height, inner.depth, { font, style: 'D', cramped: false });
  const left = find(t, 'left');
  assert.ok(left.box.height + left.box.depth >= need - 1e-9);
  close(left.y + (left.box.height - left.box.depth) / 2, c.axisHeight);
});

test('assemblies reach the target length with legal overlaps', () => {
  const gid = font.glyphId(0x28)!;
  const asm = font.construction(gid, true)!.assembly!;
  const min = font.data.minConnectorOverlap;
  for (const target of [4000, 5000, 7777, 12000]) {
    const a = assemble(asm.parts, target, min);
    close(a.length, target, `assembly length for ${target}`);
    assert.equal(a.overlaps.length, a.parts.length - 1);
    a.overlaps.forEach((o, i) => {
      assert.ok(o >= min - 1e-9, 'overlap at least the minimum');
      const cap = Math.min(a.parts[i]!.endConnector, a.parts[i + 1]!.startConnector);
      assert.ok(o <= cap + 1e-9, 'overlap within the connectors');
    });
    const sum = a.parts.reduce((s, p) => s + p.fullAdvance, 0) - a.overlaps.reduce((s, o) => s + o, 0);
    close(sum, a.length);
  }
  const huge = verticalGlyph(font, 0x28, 8, 1).box;
  assert.equal(huge.role, 'assembly');
  close(huge.height + huge.depth, 8);
});

test('accents attach at the base glyph\'s top accent point', () => {
  for (const cp of [0x1d453, 0x1d44e, 0x1d434]) {
    const ch = String.fromCodePoint(cp - (cp === 0x1d434 ? 0x1d434 - 0x41 : 0x1d44e - 0x61));
    const t = tree(`\\hat{${ch}}`);
    const base = glyphOf(t, cp), acc = glyphOf(t, 0x302);
    const ga = font.glyph(acc.gid);
    const accAttach = ga.hasTopAccent ? ga.topAccent : (ga.xMin + ga.xMax) / 2;
    close(acc.x + accAttach, base.x + font.glyph(base.gid).topAccent, `accent on ${ch}`);
  }
  const tall = tree('\\hat{A}');
  const acc = glyphOf(tall, 0x302);
  close(acc.y, font.glyph(glyphOf(tall, 0x1d434).gid).height - c.accentBaseHeight, 'raised above accentBaseHeight');
});

test('overline and underline gaps, thickness and extra space', () => {
  const t = tree('\\overline{x}');
  const r = find(t, 'overbar');
  const body = find(t, 'overlined');
  close(r.y - body.box.height, c.overbarVerticalGap);
  close(r.box.height, c.overbarRuleThickness);
  close(find(t, 'overline').box.height, r.y + c.overbarRuleThickness + c.overbarExtraAscender);
  const u = tree('\\underline{y}');
  const ur = find(u, 'underbar');
  close(-(ur.y + 0) - find(u, 'underlined').box.depth, c.underbarVerticalGap + c.underbarRuleThickness);
});

test('arrays align columns left, centre and right', () => {
  const t = tree('\\begin{array}{lcr} a & a & a \\\\ www & www & www \\end{array}');
  const cells = findAll(t, 'cell');
  const [l1, c1, r1, l2, c2, r2] = cells;
  close(l1!.x, l2!.x, 'left edges');
  close(c1!.x + c1!.box.width / 2, c2!.x + c2!.box.width / 2, 'centres');
  close(r1!.x + r1!.box.width, r2!.x + r2!.box.width, 'right edges');
  const m = tree('\\begin{matrix} a \\\\ b \\end{matrix}');
  const rows = findAll(m, 'row');
  assert.ok(rows[0]!.y - rows[1]!.y >= 1.2 - 1e-9, 'rows at least one baseline skip apart');
  const centre = (find(m, 'array').y * 2 + find(m, 'array').box.height - find(m, 'array').box.depth) / 2;
  close(centre, c.axisHeight, 'centred on the axis');
});

test('aligned puts relation spacing after the alignment point', () => {
  const t = tree('\\begin{aligned} a &= b \\end{aligned}');
  assert.equal(findAll(t, 'space:ord-rel').length, 1);
});

test('font commands use Unicode math alphanumerics including holes', () => {
  const cps = (src: string) => glyphs(tree(src)).map((g) => g.cp);
  assert.deepEqual(cps('\\mathbb{RZ}'), [0x211d, 0x2124]);
  assert.deepEqual(cps('\\mathcal{LA}'), [0x2112, 0x1d49c]);
  assert.deepEqual(cps('\\mathbf{v}'), [0x1d42f]);
  assert.deepEqual(cps('\\mathrm{d}'), [0x64]);
  assert.deepEqual(cps('h'), [0x210e]);
  assert.deepEqual(cps('\\alpha\\Gamma'), [0x1d6fc, 0x393]);
  assert.deepEqual(cps('\\boldsymbol{\\alpha}'), [0x1d736]);
});

test('phantoms keep size but draw nothing', () => {
  const t = tree('\\phantom{xyz}');
  const p = find(t, 'phantom');
  const real = tree('xyz');
  close(p.box.width, real.width);
  const h = find(tree('\\hphantom{\\frac{a}{b}}'), 'phantom').box;
  assert.equal(h.height, 0);
  assert.ok(h.width > 0);
});

test('spacing commands', () => {
  const w = (src: string) => walk(tree(src)).filter((e) => e.box.role === 'space').reduce((s, e) => s + e.box.width, 0);
  close(w('a\\,b'), 3 / 18);
  close(w('a\\;b'), 5 / 18);
  close(w('a\\quad b'), 1);
  close(w('a\\qquad b'), 2);
  close(w('a\\!b'), -3 / 18);
  close(w('a\\hspace{2em}b'), 2);
});

test('unknown commands render as an error box instead of throwing', () => {
  const t = tree('a + \\nosuch + b');
  const e = find(t, 'error');
  assert.ok(e.box.width > 0);
  assert.equal(glyphs(t).filter((g) => g.cp === 0x5c).length, 1, 'shows the backslash of the source');
});
