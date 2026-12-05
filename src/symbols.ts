// Command and character tables: Unicode code points and TeX atom classes.

export type AtomClass = 'ord' | 'op' | 'bin' | 'rel' | 'open' | 'close' | 'punct' | 'inner';

/** name -> [code point, class] */
export const SYMBOLS: Record<string, [number, AtomClass]> = {};

function add(cls: AtomClass, table: string): void {
  for (const entry of table.trim().split(/\s+/)) {
    const [name, hex] = entry.split(':');
    if (name && hex) SYMBOLS[name] = [parseInt(hex, 16), cls];
  }
}

// Greek: lowercase are italic ordinary letters, uppercase upright.
add('ord', `
alpha:3b1 beta:3b2 gamma:3b3 delta:3b4 epsilon:3f5 zeta:3b6 eta:3b7 theta:3b8 iota:3b9 kappa:3ba
lambda:3bb mu:3bc nu:3bd xi:3be pi:3c0 rho:3c1 sigma:3c3 tau:3c4 upsilon:3c5 phi:3d5 chi:3c7
psi:3c8 omega:3c9 varepsilon:3b5 vartheta:3d1 varpi:3d6 varrho:3f1 varsigma:3c2 varphi:3c6
Gamma:393 Delta:394 Theta:398 Lambda:39b Xi:39e Pi:3a0 Sigma:3a3 Upsilon:3a5 Phi:3a6 Psi:3a8 Omega:3a9
infty:221e partial:2202 nabla:2207 hbar:210f ell:2113 Re:211c Im:2111 aleph:2135 wp:2118
emptyset:2205 varnothing:2205 forall:2200 exists:2203 nexists:2204 neg:ac lnot:ac top:22a4 bot:22a5
angle:2220 triangle:25b3 prime:2032 dagger:2020 ddagger:2021 ldots:2026 cdots:22ef vdots:22ee
ddots:22f1 dots:2026 imath:131 jmath:237 surd:221a flat:266d natural:266e sharp:266f clubsuit:2663
diamondsuit:2662 heartsuit:2661 spadesuit:2660 backslash:5c vert:7c Vert:2016 checkmark:2713
`);
add('bin', `
pm:b1 mp:2213 times:d7 div:f7 cdot:22c5 ast:2217 circ:2218 bullet:2219 cap:2229 cup:222a
wedge:2227 land:2227 vee:2228 lor:2228 setminus:2216 oplus:2295 ominus:2296 otimes:2297 oslash:2298
odot:2299 star:22c6 uplus:228e sqcap:2293 sqcup:2294 amalg:2a3f diamond:22c4 bigtriangleup:25b3 bigtriangledown:25bd
`);
add('rel', `
leq:2264 le:2264 geq:2265 ge:2265 neq:2260 ne:2260 equiv:2261 approx:2248 cong:2245 sim:223c
simeq:2243 propto:221d ll:226a gg:226b subset:2282 supset:2283 subseteq:2286 supseteq:2287 in:2208
ni:220b notin:2209 mid:2223 parallel:2225 perp:27c2 vdash:22a2 dashv:22a3 models:22a8 prec:227a succ:227b
preceq:2aaf succeq:2ab0 asymp:224d doteq:2250 leqslant:2a7d geqslant:2a7e to:2192 rightarrow:2192
leftarrow:2190 gets:2190 leftrightarrow:2194 Rightarrow:21d2 Leftarrow:21d0 Leftrightarrow:21d4
implies:27f9 impliedby:27f8 iff:27fa mapsto:21a6 longrightarrow:27f6 longleftarrow:27f5
longmapsto:27fc uparrow:2191 downarrow:2193 Uparrow:21d1 Downarrow:21d3 nearrow:2197 searrow:2198
hookrightarrow:21aa hookleftarrow:21a9 rightleftharpoons:21cc triangleq:225c coloneqq:2254
`);
add('punct', 'ldotp:2e cdotp:22c5 colon:3a');
add('open', 'langle:27e8 lbrace:7b lfloor:230a lceil:2308 lvert:7c lVert:2016 lbrack:5b');
add('close', 'rangle:27e9 rbrace:7d rfloor:230b rceil:2309 rvert:7c rVert:2016 rbrack:5d');
SYMBOLS['{'] = [0x7b, 'open'];
SYMBOLS['}'] = [0x7d, 'close'];
SYMBOLS['|'] = [0x2016, 'ord'];
SYMBOLS['%'] = [0x25, 'ord'];
SYMBOLS['$'] = [0x24, 'ord'];
SYMBOLS['#'] = [0x23, 'ord'];
SYMBOLS['&'] = [0x26, 'ord'];
SYMBOLS['_'] = [0x5f, 'ord'];

/** Big operators: name -> [code point, limits in display style by default] */
export const BIG_OPS: Record<string, [number, boolean]> = {
  sum: [0x2211, true], prod: [0x220f, true], coprod: [0x2210, true], int: [0x222b, false],
  iint: [0x222c, false], iiint: [0x222d, false], oint: [0x222e, false], bigcup: [0x22c3, true],
  bigcap: [0x22c2, true], bigvee: [0x22c1, true], bigwedge: [0x22c0, true], bigoplus: [0x2a01, true],
  bigotimes: [0x2a02, true], bigodot: [0x2a00, true], biguplus: [0x2a04, true], bigsqcup: [0x2a06, true],
};

/** Named operators set upright: name -> limits in display style */
export const NAMED_OPS: Record<string, boolean> = {
  lim: true, limsup: true, liminf: true, max: true, min: true, sup: true, inf: true, det: true,
  Pr: true, gcd: true, argmax: true, argmin: true,
  sin: false, cos: false, tan: false, cot: false, sec: false, csc: false, sinh: false, cosh: false,
  tanh: false, coth: false, arcsin: false, arccos: false, arctan: false, log: false, ln: false,
  lg: false, exp: false, ker: false, dim: false, deg: false, arg: false, hom: false,
};

/** Accents: name -> [combining code point, stretchy] */
export const ACCENTS: Record<string, [number, boolean]> = {
  hat: [0x302, false], widehat: [0x302, true], tilde: [0x303, false], widetilde: [0x303, true],
  bar: [0x304, false], vec: [0x20d7, false], dot: [0x307, false], ddot: [0x308, false],
  check: [0x30c, false], breve: [0x306, false], acute: [0x301, false], grave: [0x300, false],
  mathring: [0x30a, false], overrightarrow: [0x20d7, true], overleftarrow: [0x20d6, true],
};

/** Delimiter names usable after \left, \right, \middle and \big. */
export const DELIMS: Record<string, number> = {
  '(': 0x28, ')': 0x29, '[': 0x5b, ']': 0x5d, '\\{': 0x7b, '\\}': 0x7d, '\\lbrace': 0x7b,
  '\\rbrace': 0x7d, '|': 0x7c, '\\|': 0x2016, '\\vert': 0x7c, '\\Vert': 0x2016, '\\lvert': 0x7c,
  '\\rvert': 0x7c, '\\lVert': 0x2016, '\\rVert': 0x2016, '\\langle': 0x27e8, '\\rangle': 0x27e9,
  '<': 0x27e8, '>': 0x27e9, '\\lfloor': 0x230a, '\\rfloor': 0x230b, '\\lceil': 0x2308,
  '\\rceil': 0x2309, '/': 0x2f, '\\backslash': 0x5c, '\\uparrow': 0x2191, '\\downarrow': 0x2193,
  '\\Uparrow': 0x21d1, '\\Downarrow': 0x21d3, '\\lbrack': 0x5b, '\\rbrack': 0x5d, '.': 0,
};

/** Single characters typed directly in math mode. */
export function charClass(ch: string): [number, AtomClass] {
  const cp = ch.codePointAt(0) ?? 0;
  switch (ch) {
    case '+': return [cp, 'bin'];
    case '-': return [0x2212, 'bin'];
    case '*': return [0x2217, 'bin'];
    case '=': case '<': case '>': case ':': return [cp, 'rel'];
    case ',': case ';': return [cp, 'punct'];
    case '(': case '[': return [cp, 'open'];
    case ')': case ']': case '!': case '?': return [cp, 'close'];
    default: return [cp, 'ord'];
  }
}

export type MathVariant =
  | 'normal' | 'italic' | 'bold' | 'bold-italic' | 'double-struck' | 'script' | 'fraktur'
  | 'sans-serif' | 'monospace';

const LATIN_BASE: Record<Exclude<MathVariant, 'normal'>, number> = {
  bold: 0x1d400, italic: 0x1d434, 'bold-italic': 0x1d468, script: 0x1d49c, fraktur: 0x1d504,
  'double-struck': 0x1d538, 'sans-serif': 0x1d5a0, monospace: 0x1d670,
};

/** Letters whose math alphanumeric slot is a hole filled by the Letterlike Symbols block. */
const HOLES: Record<string, number> = {
  'italic:h': 0x210e,
  'script:B': 0x212c, 'script:E': 0x2130, 'script:F': 0x2131, 'script:H': 0x210b, 'script:I': 0x2110,
  'script:L': 0x2112, 'script:M': 0x2133, 'script:R': 0x211b, 'script:e': 0x212f, 'script:g': 0x210a,
  'script:o': 0x2134,
  'fraktur:C': 0x212d, 'fraktur:H': 0x210c, 'fraktur:I': 0x2111, 'fraktur:R': 0x211c, 'fraktur:Z': 0x2128,
  'double-struck:C': 0x2102, 'double-struck:H': 0x210d, 'double-struck:N': 0x2115,
  'double-struck:P': 0x2119, 'double-struck:Q': 0x211a, 'double-struck:R': 0x211d,
  'double-struck:Z': 0x2124,
};

const DIGIT_BASE: Partial<Record<MathVariant, number>> = {
  bold: 0x1d7ce, 'double-struck': 0x1d7d8, monospace: 0x1d7f6,
};

/** Maps a character to its Unicode math alphanumeric form, as unicode-math does. */
export function mathAlphanumeric(cp: number, variant: MathVariant): number {
  if (variant === 'normal') return cp;
  const ch = String.fromCodePoint(cp);
  const hole = HOLES[`${variant}:${ch}`];
  if (hole !== undefined) return hole;
  if (cp >= 0x41 && cp <= 0x5a) return LATIN_BASE[variant] + cp - 0x41;
  if (cp >= 0x61 && cp <= 0x7a) return LATIN_BASE[variant] + 26 + cp - 0x61;
  if (cp >= 0x30 && cp <= 0x39) {
    const base = DIGIT_BASE[variant];
    return base === undefined ? cp : base + cp - 0x30;
  }
  // Greek: italic, bold and bold italic have their own blocks.
  const greekBase: Partial<Record<MathVariant, number>> = { bold: 0x1d6a8, italic: 0x1d6e2, 'bold-italic': 0x1d71c };
  const gb = greekBase[variant];
  if (gb !== undefined) {
    if (cp >= 0x391 && cp <= 0x3a9) return gb + cp - 0x391;
    if (cp >= 0x3b1 && cp <= 0x3c9) return gb + 26 + cp - 0x3b1;
    const extra: Record<number, number> = { 0x3f5: 52, 0x3d1: 53, 0x3f0: 54, 0x3d5: 55, 0x3f1: 56, 0x3d6: 57, 0x2202: 51, 0x2207: 25 };
    const off = extra[cp];
    if (off !== undefined) return gb + off;
  }
  return cp;
}
