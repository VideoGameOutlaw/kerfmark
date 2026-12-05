import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, placeBoxes } from '../src/index.ts';
import { font } from './helpers.ts';

test('SVG has a viewBox, glyph defs used by <use>, and baseline metadata', () => {
  const r = render('x^2', font, { fontSize: 20, idPrefix: 't' });
  assert.match(r.svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="[\d.]+" height="[\d.]+" viewBox="/);
  const defs = [...r.svg.matchAll(/<path id="(t\d+)"/g)].map((m) => m[1]);
  const uses = [...r.svg.matchAll(/<use href="#(t\d+)"/g)].map((m) => m[1]);
  assert.equal(defs.length, 2);
  assert.deepEqual([...new Set(uses)].sort(), [...defs].sort());
  const pad = 0.1;
  assert.ok(Math.abs(r.baseline - (r.box.height + pad) * 20) < 1e-9);
  assert.ok(Math.abs(r.height - (r.box.height + r.box.depth + 2 * pad) * 20) < 1e-9);
  assert.match(r.svg, new RegExp(`data-baseline="${Math.round(r.baseline * 1000) / 1000}"`));
});

test('a glyph used twice is defined once', () => {
  const r = render('xxx', font);
  assert.equal([...r.svg.matchAll(/<path id=/g)].length, 1);
  assert.equal([...r.svg.matchAll(/<use /g)].length, 3);
});

test('aria-label carries the escaped source', () => {
  const r = render('a<b & c', font);
  assert.match(r.svg, /role="img" aria-label="a&lt;b &amp; c"/);
});

test('MathML output', () => {
  const r = render('\\frac{x^2}{\\sqrt{y}}', font, { mathml: true });
  assert.equal(r.mathml, '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mfrac><msup><mi>𝑥</mi><mn>2</mn></msup><msqrt><mi>𝑦</mi></msqrt></mfrac></math>');
  assert.match(render('\\bad', font, { mathml: true }).mathml!, /<merror><mtext>\\bad<\/mtext><\/merror>/);
});

test('errors are returned alongside a rendered error box', () => {
  const r = render('x + \\nope', font);
  assert.equal(r.errors.length, 1);
  assert.match(r.svg, /stroke="#c62828"/);
});

test('placeBoxes reports every box with absolute positions', () => {
  const r = render('a+b', font);
  const boxes = placeBoxes(r.tree);
  assert.equal(boxes[0]!.parent, -1);
  const kerns = boxes.filter((b) => b.kind === 'kern' && b.role.startsWith('space:'));
  assert.equal(kerns.length, 2);
  const glyphXs = boxes.filter((b) => b.kind === 'glyph').map((b) => b.x);
  assert.deepEqual(glyphXs, [...glyphXs].sort((a, b) => a - b));
});

test('every gallery-style construct renders without throwing and with finite sizes', async () => {
  const { GALLERY } = await import('../src/gallery.ts');
  for (const g of GALLERY) {
    const r = render(g.tex, font);
    assert.ok(Number.isFinite(r.width) && r.width > 0, g.name);
    assert.ok(!r.svg.includes('NaN'), `${g.name} has NaN`);
  }
});
