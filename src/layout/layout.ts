// Math list to box tree, following TeX's Appendix G with the parameters taken
// from the OpenType MATH table (the mapping used by LuaTeX and XeTeX).
import { hpack, kern, rule, vplace, type Box, type HListBox } from '../box.ts';
import type { MathFont } from '../font/data.ts';
import type { ConstantName } from '../font/math-table.ts';
import type { Node, Style } from '../parser.ts';
import { mathAlphanumeric, type AtomClass } from '../symbols.ts';
import { glyphBox, horizontalGlyph, verticalGlyph } from './stretch.ts';
import { layoutArray } from './array.ts';

export interface Ctx {
  font: MathFont;
  style: Style;
  cramped: boolean;
}

export const NULL_DELIMITER_SPACE = 0.12;
const DELIMITER_FACTOR = 901;
const DELIMITER_SHORTFALL = 0.5;

export function scaleOf(ctx: Ctx): number {
  const c = ctx.font.c;
  if (ctx.style === 'S') return c.scriptPercentScaleDown / 100;
  if (ctx.style === 'SS') return c.scriptScriptPercentScaleDown / 100;
  return 1;
}

/** A MathConstants length at the size of the current style, in em. */
export function k(ctx: Ctx, name: ConstantName): number {
  return ctx.font.c[name] * scaleOf(ctx);
}

export const isDisplay = (ctx: Ctx) => ctx.style === 'D';

export function supStyle(ctx: Ctx): Ctx {
  const s: Style = ctx.style === 'D' || ctx.style === 'T' ? 'S' : 'SS';
  return { ...ctx, style: s };
}
export function subStyle(ctx: Ctx): Ctx { return { ...supStyle(ctx), cramped: true }; }
export function numStyle(ctx: Ctx): Ctx {
  const s: Style = ctx.style === 'D' ? 'T' : ctx.style === 'T' ? 'S' : 'SS';
  return { ...ctx, style: s };
}
export function denStyle(ctx: Ctx): Ctx { return { ...numStyle(ctx), cramped: true }; }
export function cramp(ctx: Ctx): Ctx { return { ...ctx, cramped: true }; }

/** Result of laying out one atom's nucleus. */
interface Nucleus {
  box: Box;
  cls: AtomClass;
  /** italic correction of a lone glyph nucleus, applied to superscripts */
  italic: number;
  /** glyph id when the nucleus is a single glyph (for math kerning and accents) */
  gid: number | null;
  limits: boolean;
}

// Inter-atom spacing (TeXbook chapter 18): rows are the left atom, columns
// the right one, in the order ord op bin rel open close punct inner.
// 0 none, 1 thin, 2 medium, 3 thick; upper-case letters only in D and T styles.
const CLASSES: AtomClass[] = ['ord', 'op', 'bin', 'rel', 'open', 'close', 'punct', 'inner'];
const SPACING = [
  '01BC000A', // ord
  '110C000A', // op
  'BB00B00B', // bin
  'CC00C00C', // rel
  '00000000', // open
  '01BC000A', // close
  'AA0AAAAA', // punct
  'A1BCA0AA', // inner
];

export function interAtomSpace(left: AtomClass, right: AtomClass, style: Style): number {
  const row = SPACING[CLASSES.indexOf(left)] ?? '';
  const code = row[CLASSES.indexOf(right)] ?? '0';
  const script = style === 'S' || style === 'SS';
  switch (code) {
    case '1': return 3;
    case 'A': return script ? 0 : 3;
    case 'B': return script ? 0 : 4;
    case 'C': return script ? 0 : 5;
    default: return 0;
  }
}

function mu(ctx: Ctx, n: number): number {
  return (n / 18) * scaleOf(ctx);
}

/** TeX's rule 5 and 6: a Bin that cannot be binary becomes Ord. */
export function resolveBins(classes: AtomClass[]): AtomClass[] {
  const out = classes.slice();
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== 'bin') continue;
    const prev = i > 0 ? out[i - 1] : undefined;
    if (prev === undefined || prev === 'bin' || prev === 'op' || prev === 'rel' || prev === 'open' || prev === 'punct') {
      out[i] = 'ord';
    }
  }
  for (let i = 1; i < out.length; i++) {
    const c = out[i];
    if ((c === 'rel' || c === 'close' || c === 'punct') && out[i - 1] === 'bin') out[i - 1] = 'ord';
  }
  if (out.at(-1) === 'bin') out[out.length - 1] = 'ord';
  return out;
}

/** Lays out a math list as an hlist. */
export function layoutList(nodes: Node[], ctx0: Ctx, role = 'list'): HListBox {
  let ctx = ctx0;
  type Item = { kind: 'atom'; cls: AtomClass; box: Box; style: Style } | { kind: 'other'; box: Box };
  const items: Item[] = [];
  for (const n of nodes) {
    if (n.type === 'style') { ctx = { ...ctx, style: n.style }; continue; }
    if (n.type === 'space') {
      items.push({ kind: 'other', box: kern(n.em + mu(ctx, n.mu), 'space') });
      continue;
    }
    const nuc = layoutNode(n, ctx);
    // Rule 17: a lone character keeps its italic correction as a kern.
    const box = nuc.italic > 0 && nuc.gid !== null && n.type !== 'op'
      ? hpack([nuc.box, kern(nuc.italic, 'italic-correction')], 'char')
      : nuc.box;
    items.push({ kind: 'atom', cls: nuc.cls, box, style: ctx.style });
  }
  const atoms = items.filter((it): it is Extract<Item, { kind: 'atom' }> => it.kind === 'atom');
  const resolved = resolveBins(atoms.map((a) => a.cls));
  atoms.forEach((a, i) => { a.cls = resolved[i]!; });
  const children: Box[] = [];
  let prev: Extract<Item, { kind: 'atom' }> | null = null;
  for (const it of items) {
    if (it.kind === 'atom') {
      if (prev) {
        const space = interAtomSpace(prev.cls, it.cls, it.style);
        if (space) children.push(kern(mu({ ...ctx0, style: it.style }, space), `space:${prev.cls}-${it.cls}`));
      }
      prev = it;
    }
    children.push(it.box);
  }
  return hpack(children, role);
}

function errorBox(source: string, ctx: Ctx): Box {
  const s = scaleOf(ctx);
  const kids: Box[] = [];
  for (const ch of source) {
    const cp = ch.codePointAt(0)!;
    const gid = ctx.font.glyphId(cp) ?? ctx.font.glyphId(0x3f);
    if (gid !== undefined) kids.push(glyphBox(ctx.font, gid, s, cp));
  }
  const h = hpack(kids, 'error');
  h.color = 'error';
  return h;
}

/** Script level of a style: 0 for D and T, 1 for S, 2 for SS (selects the ssty glyph form). */
export function scriptLevel(ctx: Ctx): 0 | 1 | 2 {
  return ctx.style === 'S' ? 1 : ctx.style === 'SS' ? 2 : 0;
}

function charNucleus(cp: number, cls: AtomClass, ctx: Ctx): Nucleus {
  const base = ctx.font.glyphId(cp);
  if (base === undefined) {
    return { box: errorBox(String.fromCodePoint(cp), ctx), cls: 'ord', italic: 0, gid: null, limits: false };
  }
  // Scripts use the font's script-size forms (OpenType ssty), as LuaTeX and XeTeX do.
  const gid = ctx.font.scriptForm(base, scriptLevel(ctx));
  const s = scaleOf(ctx);
  const box = glyphBox(ctx.font, gid, s, cp);
  return { box, cls, italic: ctx.font.glyph(gid).italic * s, gid, limits: false };
}

function textBox(text: string, variant: Parameters<typeof mathAlphanumeric>[1], ctx: Ctx): Box {
  const s = scaleOf(ctx);
  const kids: Box[] = [];
  for (const ch of text) {
    const cp = mathAlphanumeric(ch.codePointAt(0)!, variant);
    if (ch === ' ') {
      const sp = ctx.font.glyphId(0x20);
      kids.push(kern(sp === undefined ? 0.25 * s : ctx.font.glyph(sp).advance * s, 'space'));
      continue;
    }
    const gid = ctx.font.glyphId(cp) ?? ctx.font.glyphId(ch.codePointAt(0)!);
    if (gid === undefined) kids.push(errorBox(ch, ctx));
    else kids.push(glyphBox(ctx.font, gid, s, cp));
  }
  return hpack(kids, 'text');
}

/** Lays out one node as a nucleus (without inter-atom spacing). */
export function layoutNode(n: Node, ctx: Ctx): Nucleus {
  const plain = (box: Box, cls: AtomClass = 'ord'): Nucleus => ({ box, cls, italic: 0, gid: null, limits: false });
  switch (n.type) {
    case 'atom': return charNucleus(mathAlphanumeric(n.cp, n.variant), n.cls, ctx);
    case 'group': {
      const first = n.body[0];
      if (first?.type === 'atom' && first.cp === 0x338) return plain(layoutNegation(n.body.slice(1), ctx), n.cls);
      if (n.body.length === 1 && n.body[0]!.type === 'atom' && n.cls === 'ord') {
        const inner = layoutNode(n.body[0]!, ctx);
        return { ...inner, cls: 'ord' };
      }
      // $...$ inside \text is inline math: text style at the current size.
      const inner = n.textMath && ctx.style === 'D' ? { ...ctx, style: 'T' as const } : ctx;
      return plain(layoutList(n.body, inner, 'group'), n.cls);
    }
    case 'text': return plain(textBox(n.text, n.variant, ctx));
    case 'error': return plain(errorBox(n.source, ctx));
    case 'space': return plain(kern(n.em + mu(ctx, n.mu), 'space'));
    case 'style': return plain(kern(0));
    case 'phantom': {
      const b = layoutList(n.body, ctx, 'phantom');
      const p = hpack([], 'phantom');
      p.width = n.mode === 'v' ? 0 : b.width;
      p.height = n.mode === 'h' ? 0 : b.height;
      p.depth = n.mode === 'h' ? 0 : b.depth;
      p.hidden = true;
      return plain(p);
    }
    case 'frac': return plain(layoutFraction(n, ctx), 'inner');
    case 'sqrt': return plain(layoutRadical(n.body, n.index, ctx));
    case 'scripts': return layoutScripts(n, ctx);
    case 'op': return layoutOp(n, ctx);
    case 'accent': return plain(layoutAccent(n, ctx));
    case 'bar': return plain(layoutBar(n.body, n.over, ctx));
    case 'brace': {
      const b = layoutBrace(n.body, n.over, ctx);
      return { box: b, cls: 'op', italic: 0, gid: null, limits: true };
    }
    case 'leftright': return plain(layoutLeftRight(n.delims, n.parts, ctx), 'inner');
    case 'bigdelim': {
      const size = [0, 0.85, 1.15, 1.45, 1.75][n.size] ?? 1;
      return plain(axisCentered(delimBox(n.cp, size * scaleOf(ctx), ctx), ctx), n.cls);
    }
    case 'array': return plain(layoutArray(n, ctx), 'inner');
  }
}

/**
 * \not: U+0338 has no advance and its ink lies left of its origin (it is a
 * combining overlay), so it is centred over the relation that follows.
 */
function layoutNegation(rest: Node[], ctx: Ctx): Box {
  const rel = layoutList(rest, ctx, 'negated');
  const gid = ctx.font.glyphId(0x338);
  if (gid === undefined) return rel;
  const s = scaleOf(ctx);
  const slash = glyphBox(ctx.font, gid, s, 0x338);
  const g = ctx.font.glyph(gid);
  const x = rel.width / 2 - ((g.xMin + g.xMax) / 2) * s;
  const v = vplace([{ box: rel, x: 0, y: 0 }, { box: slash, x, y: 0 }], 'not', rel.width);
  v.width = rel.width;
  return v;
}

function delimBox(cp: number, size: number, ctx: Ctx): Box {
  if (cp === 0) return kern(NULL_DELIMITER_SPACE * scaleOf(ctx), 'nulldelimiter');
  return verticalGlyph(ctx.font, cp, size, scaleOf(ctx)).box;
}

/** Wraps a box in an hlist shifted so that its vertical centre sits on the math axis. */
export function axisCentered(box: Box, ctx: Ctx): HListBox {
  const shift = k(ctx, 'axisHeight') - (box.height - box.depth) / 2;
  return hpack([box], 'axis-centered', [shift]);
}

/** Delimiter size TeX asks for around a formula of the given height and depth. */
export function delimiterSize(height: number, depth: number, ctx: Ctx): number {
  const axis = k(ctx, 'axisHeight');
  const maxDist = Math.max(height - axis, depth + axis);
  return Math.max((maxDist * 2 * DELIMITER_FACTOR) / 1000, 2 * maxDist - DELIMITER_SHORTFALL * scaleOf(ctx));
}

export function layoutLeftRight(delims: number[], parts: Node[][], ctx: Ctx): HListBox {
  const bodies = parts.map((p) => layoutList(p, ctx, 'delimited'));
  const height = Math.max(0, ...bodies.map((b) => b.height));
  const depth = Math.max(0, ...bodies.map((b) => b.depth));
  const size = delimiterSize(height, depth, ctx);
  const kids: Box[] = [];
  delims.forEach((cp, i) => {
    const d = axisCentered(delimBox(cp, size, ctx), ctx);
    d.role = i === 0 ? 'left' : i === delims.length - 1 ? 'right' : 'middle';
    kids.push(d);
    const body = bodies[i];
    if (body) kids.push(body);
  });
  return hpack(kids, 'leftright');
}

export function layoutFraction(n: Extract<Node, { type: 'frac' }>, ctx0: Ctx): HListBox {
  const ctx = n.style ? { ...ctx0, style: n.style } : ctx0;
  const num = layoutList(n.num, numStyle(ctx), 'numerator');
  const den = layoutList(n.den, denStyle(ctx), 'denominator');
  const D = isDisplay(ctx);
  const axis = k(ctx, 'axisHeight');
  const width = Math.max(num.width, den.width);
  let up: number;
  let down: number;
  const kids: { box: Box; x: number; y: number }[] = [];
  if (n.rule) {
    const t = k(ctx, 'fractionRuleThickness');
    up = Math.max(
      k(ctx, D ? 'fractionNumeratorDisplayStyleShiftUp' : 'fractionNumeratorShiftUp'),
      axis + t / 2 + k(ctx, D ? 'fractionNumDisplayStyleGapMin' : 'fractionNumeratorGapMin') + num.depth,
    );
    down = Math.max(
      k(ctx, D ? 'fractionDenominatorDisplayStyleShiftDown' : 'fractionDenominatorShiftDown'),
      den.height - (axis - t / 2 - k(ctx, D ? 'fractionDenomDisplayStyleGapMin' : 'fractionDenominatorGapMin')),
    );
    kids.push({ box: rule(width, t / 2, t / 2, 'fraction-rule'), x: 0, y: axis });
  } else {
    up = k(ctx, D ? 'stackTopDisplayStyleShiftUp' : 'stackTopShiftUp');
    down = k(ctx, D ? 'stackBottomDisplayStyleShiftDown' : 'stackBottomShiftDown');
    const gap = k(ctx, D ? 'stackDisplayStyleGapMin' : 'stackGapMin');
    const clearance = up - num.depth - (den.height - down);
    if (clearance < gap) {
      up += (gap - clearance) / 2;
      down += (gap - clearance) / 2;
    }
  }
  kids.push({ box: num, x: (width - num.width) / 2, y: up });
  kids.push({ box: den, x: (width - den.width) / 2, y: -down });
  const v = vplace(kids, 'fraction', width);
  const s = scaleOf(ctx);
  const size = D ? 2.39 : 1.01;
  const left = n.left ? axisCentered(verticalGlyph(ctx.font, n.left, size * s, s).box, ctx) : kern(NULL_DELIMITER_SPACE * s, 'nulldelimiter');
  const right = n.right ? axisCentered(verticalGlyph(ctx.font, n.right, size * s, s).box, ctx) : kern(NULL_DELIMITER_SPACE * s, 'nulldelimiter');
  return hpack([left, v, right], n.rule ? 'frac' : 'stack');
}

export function layoutRadical(bodyNodes: Node[], index: Node[] | null, ctx: Ctx): HListBox {
  const body = layoutList(bodyNodes, cramp(ctx), 'radicand');
  const t = k(ctx, 'radicalRuleThickness');
  let gap = k(ctx, isDisplay(ctx) ? 'radicalDisplayStyleVerticalGap' : 'radicalVerticalGap');
  const target = body.height + body.depth + gap + t;
  const { box: sign } = verticalGlyph(ctx.font, 0x221a, target, scaleOf(ctx));
  const total = sign.height + sign.depth;
  if (total > target) gap += (total - target) / 2;
  const ruleTop = body.height + gap + t;
  const signShift = ruleTop - sign.height;
  const over = vplace([
    { box: body, x: 0, y: 0 },
    { box: rule(body.width, t, 0, 'radical-rule'), x: 0, y: body.height + gap },
    { box: kern(0), x: 0, y: ruleTop + k(ctx, 'radicalExtraAscender') },
  ], 'radical-body');
  // A zero-size kern at the top records the extra ascender in the vlist height.
  over.height = ruleTop + k(ctx, 'radicalExtraAscender');
  const kids: Box[] = [];
  const shifts: number[] = [];
  if (index) {
    const deg = layoutList(index, { ...ctx, style: 'SS', cramped: true }, 'degree');
    const raise = (ctx.font.c.radicalDegreeBottomRaisePercent / 100) * total - (sign.depth - signShift);
    kids.push(kern(k(ctx, 'radicalKernBeforeDegree'), 'kern-before-degree'), deg);
    shifts.push(0, raise + deg.depth);
    const after = Math.max(k(ctx, 'radicalKernAfterDegree'), -(k(ctx, 'radicalKernBeforeDegree') + deg.width));
    kids.push(kern(after, 'kern-after-degree'));
    shifts.push(0);
  }
  kids.push(sign, over);
  shifts.push(signShift, 0);
  return hpack(kids, 'radical', shifts);
}

function layoutAccent(n: Extract<Node, { type: 'accent' }>, ctx: Ctx): Box {
  const inner = n.body.length === 1 ? layoutNode(n.body[0]!, cramp(ctx)) : null;
  const base = inner && inner.gid !== null ? inner.box : layoutList(n.body, cramp(ctx), 'accentee');
  const s = scaleOf(ctx);
  const font = ctx.font;
  const accent = n.stretchy
    ? horizontalGlyph(font, n.cp, base.width, s)
    : glyphBox(font, font.glyphId(n.cp) ?? 0, s, n.cp);
  // Attachment points: the base glyph's top accent position (or its centre)
  // and the accent's own attachment (or the centre of its ink).
  const baseAttach = inner && inner.gid !== null ? font.glyph(inner.gid).topAccent * s : base.width / 2;
  let accAttach: number;
  if (accent.kind === 'glyph') {
    const g = font.glyph(accent.gid);
    accAttach = (g.hasTopAccent ? g.topAccent : (g.xMin + g.xMax) / 2) * s;
  } else accAttach = accent.width / 2;
  const lift = Math.max(0, base.height - k(ctx, 'accentBaseHeight'));
  const v = vplace([
    { box: base, x: 0, y: 0 },
    { box: accent, x: baseAttach - accAttach, y: lift },
  ], 'accent', base.width);
  v.width = base.width;
  return v;
}

function layoutBar(nodes: Node[], over: boolean, ctx: Ctx): Box {
  const body = layoutList(nodes, over ? cramp(ctx) : ctx, over ? 'overlined' : 'underlined');
  if (over) {
    const t = k(ctx, 'overbarRuleThickness');
    const y = body.height + k(ctx, 'overbarVerticalGap');
    const v = vplace([{ box: body, x: 0, y: 0 }, { box: rule(body.width, t, 0, 'overbar'), x: 0, y }], 'overline');
    v.height = y + t + k(ctx, 'overbarExtraAscender');
    return v;
  }
  const t = k(ctx, 'underbarRuleThickness');
  const y = -(body.depth + k(ctx, 'underbarVerticalGap') + t);
  const v = vplace([{ box: body, x: 0, y: 0 }, { box: rule(body.width, t, 0, 'underbar'), x: 0, y }], 'underline');
  v.depth = -y + k(ctx, 'underbarExtraDescender');
  return v;
}

function layoutBrace(nodes: Node[], over: boolean, ctx: Ctx): Box {
  const body = layoutList(nodes, ctx, 'braced');
  const brace = horizontalGlyph(ctx.font, over ? 0x23de : 0x23df, body.width, scaleOf(ctx));
  const gap = k(ctx, 'overbarVerticalGap');
  const x = (body.width - brace.width) / 2;
  const [inkBottom, inkTop] = inkExtent(brace, ctx.font);
  if (over) {
    const v = vplace([{ box: body, x: Math.max(0, -x), y: 0 }, { box: brace, x: Math.max(0, x), y: body.height + gap - inkBottom }], 'overbrace');
    v.height = body.height + gap + inkTop - inkBottom;
    return v;
  }
  const v = vplace([{ box: body, x: Math.max(0, -x), y: 0 }, { box: brace, x: Math.max(0, x), y: -(body.depth + gap + inkTop) }], 'underbrace');
  v.depth = body.depth + gap + inkTop - inkBottom;
  return v;
}

/** Lowest and highest ink of the glyphs in a box, relative to its baseline. */
function inkExtent(box: Box, font: MathFont): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  const walk = (b: Box, y: number): void => {
    if (b.kind === 'glyph') {
      const g = font.glyph(b.gid);
      lo = Math.min(lo, y + g.yMin * b.scale);
      hi = Math.max(hi, y + g.yMax * b.scale);
    } else if (b.kind === 'hlist') b.children.forEach((c, i) => walk(c, y + (b.shifts[i] ?? 0)));
    else if (b.kind === 'vlist') for (const c of b.children) walk(c.box, y + c.y);
  };
  walk(box, 0);
  return lo === Infinity ? [0, 0] : [lo, hi];
}

function layoutOp(n: Extract<Node, { type: 'op' }>, ctx: Ctx): Nucleus {
  const limits = n.limits === 'limits' || (n.limits === 'auto' && n.displayLimits && isDisplay(ctx));
  if (n.cp === null) {
    const box = textBox(n.name, 'normal', ctx);
    box.role = 'operator-name';
    return { box, cls: 'op', italic: 0, gid: null, limits };
  }
  const font = ctx.font;
  const gid = font.glyphId(n.cp);
  if (gid === undefined) return { box: errorBox(n.name, ctx), cls: 'op', italic: 0, gid: null, limits };
  const s = scaleOf(ctx);
  let chosen = font.scriptForm(gid, scriptLevel(ctx));
  if (isDisplay(ctx)) {
    const c = font.construction(gid, true);
    const min = font.c.displayOperatorMinHeight;
    for (const v of c?.variants ?? []) {
      chosen = v.gid;
      if (v.advance / font.em >= min) break;
    }
  }
  const g = glyphBox(font, chosen, s, n.cp);
  g.role = 'big-operator';
  return { box: axisCentered(g, ctx), cls: 'op', italic: font.glyph(chosen).italic * s, gid: chosen, limits };
}

function layoutScripts(n: Extract<Node, { type: 'scripts' }>, ctx: Ctx): Nucleus {
  const nuc: Nucleus = n.base
    ? layoutNode(n.base, ctx)
    : { box: hpack([], 'empty'), cls: 'ord', italic: 0, gid: null, limits: false };
  // Primes are superscripts (f' is f^{\prime}, as in TeX), drawn with the
  // font's script form of U+2032, which sits low for exactly this use. Runs of
  // primes become the double, triple and quadruple prime characters.
  const supNodes = n.sup ? mergePrimes(n.sup) : null;
  const sup = supNodes ? layoutList(supNodes, supStyle(ctx), 'superscript') : null;
  const sub = n.sub ? layoutList(n.sub, subStyle(ctx), 'subscript') : null;
  if (nuc.limits && nuc.cls === 'op') return { ...nuc, box: layoutLimits(nuc, sup, sub, ctx), italic: 0 };
  return { ...nuc, box: attachScripts(nuc, sup, sub, ctx), italic: 0, gid: null };
}

function mergePrimes(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const node of nodes) {
    const prev = out.at(-1);
    if (node.type === 'atom' && node.cp === 0x2032 && prev?.type === 'atom' && prev.cp >= 0x2032 && prev.cp < 0x2034) {
      out[out.length - 1] = { ...prev, cp: prev.cp + 1, span: { start: prev.span.start, end: node.span.end } };
    } else if (node.type === 'atom' && node.cp === 0x2032 && prev?.type === 'atom' && prev.cp === 0x2034) {
      out[out.length - 1] = { ...prev, cp: 0x2057, span: { start: prev.span.start, end: node.span.end } };
    } else out.push(node);
  }
  return out;
}

function layoutLimits(nuc: Nucleus, sup: HListBox | null, sub: HListBox | null, ctx: Ctx): Box {
  const base = nuc.box;
  const width = Math.max(base.width, sup?.width ?? 0, sub?.width ?? 0);
  const delta = nuc.italic;
  const kids: { box: Box; x: number; y: number }[] = [{ box: base, x: (width - base.width) / 2, y: 0 }];
  if (sup) {
    const gap = Math.max(k(ctx, 'upperLimitGapMin'), k(ctx, 'upperLimitBaselineRiseMin') - sup.depth);
    kids.push({ box: sup, x: (width - sup.width) / 2 + delta / 2, y: base.height + gap + sup.depth });
  }
  if (sub) {
    const gap = Math.max(k(ctx, 'lowerLimitGapMin'), k(ctx, 'lowerLimitBaselineDropMin') - sub.height);
    kids.push({ box: sub, x: (width - sub.width) / 2 - delta / 2, y: -(base.depth + gap + sub.height) });
  }
  const minX = Math.min(...kids.map((c) => c.x));
  if (minX < 0) for (const c of kids) c.x -= minX;
  return vplace(kids, 'limits');
}

/** TeX rule 18 with the OpenType MATH script parameters and math kerning. */
export function attachScripts(nuc: Nucleus, sup: HListBox | null, sub: HListBox | null, ctx: Ctx): Box {
  const base = nuc.box;
  // A lone character uses the fixed shifts; any other nucleus (operators
  // included) starts from its own height and depth (TeX rule 18a).
  const isOp = nuc.cls === 'op';
  const single = nuc.gid !== null && !isOp;
  let u = single ? 0 : base.height - k(ctx, 'superscriptBaselineDropMax');
  let v = single ? 0 : base.depth + k(ctx, 'subscriptBaselineDropMin');
  if (sup) {
    const shiftUp = ctx.cramped ? k(ctx, 'superscriptShiftUpCramped') : k(ctx, 'superscriptShiftUp');
    u = Math.max(u, shiftUp, sup.depth + k(ctx, 'superscriptBottomMin'));
  }
  if (sub && !sup) v = Math.max(v, k(ctx, 'subscriptShiftDown'), sub.height - k(ctx, 'subscriptTopMax'));
  if (sub && sup) {
    v = Math.max(v, k(ctx, 'subscriptShiftDown'));
    const gap = u - sup.depth - (sub.height - v);
    const min = k(ctx, 'subSuperscriptGapMin');
    if (gap < min) {
      v += min - gap;
      const psi = k(ctx, 'superscriptBottomMaxWithSubscript') - (u - sup.depth);
      if (psi > 0) { u += psi; v -= psi; }
    }
  }
  const after = k(ctx, 'spaceAfterScript');
  const kids: Box[] = [base];
  const shifts: number[] = [0];
  const s = scaleOf(ctx);
  const font = ctx.font;
  // OpenType math kerning, sampled at the two heights where script and base
  // meet; the larger value is the safe one, and only tucking in (negative) is used.
  const corner = (gid: number, c: 'topRight' | 'bottomRight', h1: number, h2: number): number =>
    Math.min(0, Math.max(font.kern(gid, c, h1 / s), font.kern(gid, c, h2 / s))) * s;
  const supKern = sup && single && nuc.gid !== null ? corner(nuc.gid, 'topRight', u - sup.depth, base.height) : 0;
  const subKern = sub && single && nuc.gid !== null ? corner(nuc.gid, 'bottomRight', sub.height - v, -base.depth) : 0;
  // Characters push the superscript right by the italic correction; operators
  // with \nolimits instead pull the subscript left by it.
  const supItalic = isOp ? 0 : nuc.italic;
  const subItalic = isOp ? -nuc.italic : 0;
  if (sup && sub) {
    const supX = supItalic + supKern;
    const subX = subItalic + subKern;
    const v2 = vplace([
      { box: sup, x: supX - Math.min(supX, subX), y: u },
      { box: sub, x: subX - Math.min(supX, subX), y: -v },
    ], 'scripts');
    kids.push(kern(Math.min(supX, subX), 'script-kern'), v2);
    shifts.push(0, 0);
  } else if (sup) {
    kids.push(kern(supItalic + supKern, 'italic-correction'), sup);
    shifts.push(0, u);
  } else if (sub) {
    kids.push(kern(subItalic + subKern, 'script-kern'), sub);
    shifts.push(0, -v);
  }
  kids.push(kern(after, 'space-after-script'));
  shifts.push(0);
  return hpack(kids, 'scripts', shifts);
}
