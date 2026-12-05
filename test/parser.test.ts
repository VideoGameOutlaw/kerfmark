import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, type Node } from '../src/parser.ts';

const types = (ns: Node[]) => ns.map((n) => n.type);

test('characters become atoms with TeX classes', () => {
  const { nodes, errors } = parse('a+1=(b)');
  assert.deepEqual(errors, []);
  assert.deepEqual(nodes.map((n) => n.type === 'atom' ? n.cls : n.type), ['ord', 'bin', 'ord', 'rel', 'open', 'ord', 'close']);
  const minus = parse('-').nodes[0]!;
  assert.ok(minus.type === 'atom' && minus.cp === 0x2212, 'hyphen becomes U+2212 minus');
});

test('scripts attach to the previous atom and combine in either order', () => {
  const { nodes } = parse('x_i^2');
  assert.equal(nodes.length, 1);
  const s = nodes[0]!;
  assert.ok(s.type === 'scripts');
  assert.equal(s.sub?.length, 1);
  assert.equal(s.sup?.length, 1);
  assert.deepEqual(s.span, { start: 0, end: 5 });
});

test('primes become a leading superscript', () => {
  const s = parse("f''^2").nodes[0]!;
  assert.ok(s.type === 'scripts');
  assert.deepEqual(s.sup!.map((n) => n.type === 'atom' ? n.cp : 0), [0x2032, 0x2032, 0x32]);
});

test('fractions, \\over and \\binom', () => {
  const f = parse('\\frac{a}{b}').nodes[0]!;
  assert.ok(f.type === 'frac' && f.rule && f.left === 0);
  const o = parse('a+b \\over c').nodes[0]!;
  assert.ok(o.type === 'frac' && o.num.length === 3 && o.den.length === 1);
  const b = parse('\\binom{n}{k}').nodes[0]!;
  assert.ok(b.type === 'frac' && !b.rule && b.left === 0x28 && b.right === 0x29);
});

test('sqrt with an optional degree', () => {
  const r = parse('\\sqrt[3]{x}').nodes[0]!;
  assert.ok(r.type === 'sqrt' && r.index?.length === 1 && r.body.length === 1);
});

test('\\left \\middle \\right collect delimiters and parts', () => {
  const n = parse('\\left\\{ x \\middle| y \\right.').nodes[0]!;
  assert.ok(n.type === 'leftright');
  assert.deepEqual(n.delims, [0x7b, 0x7c, 0]);
  assert.equal(n.parts.length, 2);
});

test('environments split rows on \\\\ and cells on &', () => {
  const n = parse('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}').nodes[0]!;
  assert.ok(n.type === 'array');
  assert.equal(n.rows.length, 2);
  assert.equal(n.rows[1]!.length, 2);
  assert.equal(n.left, 0x28);
  const a = parse('\\begin{array}{lcr} a & b & c \\end{array}').nodes[0]!;
  assert.ok(a.type === 'array');
  assert.deepEqual(a.align, ['l', 'c', 'r']);
});

test('\\newcommand with arguments expands in place', () => {
  const { nodes, errors } = parse('\\newcommand{\\pair}[2]{(#1,#2)} \\pair{a}{b}');
  assert.deepEqual(errors, []);
  assert.deepEqual(nodes.map((n) => n.type === 'atom' ? String.fromCodePoint(n.cp) : '?').join(''), '(a,b)');
});

test('recursive macros stop with an error instead of hanging', () => {
  const { errors } = parse('\\newcommand{\\loop}{\\loop x} \\loop');
  assert.equal(errors.length, 1);
  assert.match(errors[0]!.message, /expansion limit/);
});

test('unknown commands produce an error node with a precise span', () => {
  const src = 'a + \\foo + b';
  const { nodes, errors } = parse(src);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]!.message, 'unknown command \\foo');
  assert.deepEqual(errors[0]!.span, { start: 4, end: 8 });
  assert.equal(src.slice(4, 8), '\\foo');
  assert.deepEqual(types(nodes), ['atom', 'atom', 'error', 'atom', 'atom']);
});

test('structural errors are reported and parsing recovers', () => {
  assert.match(parse('{a').errors[0]!.message, /missing closing brace/);
  assert.match(parse('a}').errors[0]!.message, /unmatched closing brace/);
  assert.match(parse('\\frac{a}').errors[0]!.message, /missing argument after \\frac/);
  assert.match(parse('\\left( x').errors[0]!.message, /\\left without matching \\right/);
  assert.match(parse('x^a^b').errors[0]!.message, /double superscript/);
  const env = parse('\\begin{matrix} a \\end{pmatrix}');
  assert.match(env.errors[0]!.message, /ended by \\end\{pmatrix\}/);
  assert.match(parse('\\begin{foo} a \\end{foo} + b').errors[0]!.message, /unknown environment foo/);
  assert.match(parse('\\left\\foo x \\right)').errors[0]!.message, /not a delimiter/);
});

test('font commands set math alphanumeric variants', () => {
  const g = parse('\\mathbb{R}').nodes[0]!;
  assert.ok(g.type === 'group' || g.type === 'atom');
  const inner = g.type === 'group' ? g.body[0]! : g;
  assert.ok(inner.type === 'atom' && inner.variant === 'double-struck');
});

test('\\text keeps spaces and \\operatorname makes an operator', () => {
  const t = parse('\\text{if  x}').nodes[0]!;
  assert.ok(t.type === 'text' && t.text === 'if x');
  const o = parse('\\operatorname{rank}').nodes[0]!;
  assert.ok(o.type === 'op' && o.name === 'rank' && o.cp === null);
  const l = parse('\\sum\\limits_0').nodes[0]!;
  assert.ok(l.type === 'scripts' && l.base?.type === 'op' && l.base.limits === 'limits');
});

test('comments and spacing commands', () => {
  const { nodes } = parse('a % comment\n\\, b\\quad c');
  assert.deepEqual(types(nodes), ['atom', 'space', 'atom', 'space', 'atom']);
  const sp = nodes[1]!;
  assert.ok(sp.type === 'space' && sp.mu === 3);
});
