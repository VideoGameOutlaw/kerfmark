// Tokenizer, macro expander and parser for the LaTeX math subset.
import {
  ACCENTS, BIG_OPS, DELIMS, NAMED_OPS, SYMBOLS, charClass, type AtomClass, type MathVariant,
} from './symbols.ts';

export interface Span { start: number; end: number }

export interface ParseError { message: string; span: Span }

export type Style = 'D' | 'T' | 'S' | 'SS';

export type Node =
  | { type: 'atom'; cls: AtomClass; cp: number; variant: MathVariant; span: Span }
  | { type: 'group'; cls: AtomClass; body: Node[]; span: Span; textMath?: boolean }
  | { type: 'scripts'; base: Node | null; sup: Node[] | null; sub: Node[] | null; span: Span }
  | { type: 'frac'; num: Node[]; den: Node[]; rule: boolean; left: number; right: number; style: Style | null; span: Span }
  | { type: 'sqrt'; body: Node[]; index: Node[] | null; span: Span }
  | { type: 'leftright'; delims: number[]; parts: Node[][]; span: Span }
  | { type: 'bigdelim'; cp: number; size: number; cls: AtomClass; span: Span }
  | { type: 'op'; cp: number | null; name: string; limits: 'auto' | 'limits' | 'nolimits'; displayLimits: boolean; span: Span }
  | { type: 'accent'; cp: number; stretchy: boolean; body: Node[]; span: Span }
  | { type: 'bar'; over: boolean; body: Node[]; span: Span }
  | { type: 'brace'; over: boolean; body: Node[]; span: Span }
  | { type: 'array'; env: string; rows: Node[][][]; align: string[]; left: number; right: number; span: Span }
  | { type: 'text'; text: string; variant: MathVariant; span: Span }
  | { type: 'space'; em: number; mu: number; span: Span }
  | { type: 'phantom'; body: Node[]; mode: 'full' | 'h' | 'v'; span: Span }
  | { type: 'style'; style: Style; span: Span }
  | { type: 'error'; message: string; source: string; span: Span };

interface Token { kind: 'cmd' | 'char' | 'space' | 'eof'; text: string; span: Span }

export interface ParseResult { nodes: Node[]; errors: ParseError[] }

interface Macro { args: number; body: Token[] }

const SPACES: Record<string, [number, number]> = {
  ',': [0, 3], ':': [0, 4], '>': [0, 4], ';': [0, 5], '!': [0, -3], ' ': [0.25, 0], quad: [1, 0],
  qquad: [2, 0], thinspace: [0, 3], medspace: [0, 4], thickspace: [0, 5], negthinspace: [0, -3],
  enspace: [0.5, 0],
};

const FONT_CMDS: Record<string, MathVariant> = {
  mathrm: 'normal', mathit: 'italic', mathbf: 'bold', mathbb: 'double-struck', mathcal: 'script',
  mathscr: 'script', mathfrak: 'fraktur', mathsf: 'sans-serif', mathtt: 'monospace',
  boldsymbol: 'bold-italic', bm: 'bold-italic', mathnormal: 'italic',
};

const BIG_SIZES: Record<string, [number, AtomClass]> = {
  big: [1, 'ord'], Big: [2, 'ord'], bigg: [3, 'ord'], Bigg: [4, 'ord'],
  bigl: [1, 'open'], Bigl: [2, 'open'], biggl: [3, 'open'], Biggl: [4, 'open'],
  bigr: [1, 'close'], Bigr: [2, 'close'], biggr: [3, 'close'], Biggr: [4, 'close'],
  bigm: [1, 'rel'], Bigm: [2, 'rel'], biggm: [3, 'rel'], Biggm: [4, 'rel'],
};

const ENVIRONMENTS: Record<string, [number, number]> = {
  matrix: [0, 0], pmatrix: [0x28, 0x29], bmatrix: [0x5b, 0x5d], Bmatrix: [0x7b, 0x7d],
  vmatrix: [0x7c, 0x7c], Vmatrix: [0x2016, 0x2016], cases: [0x7b, 0], array: [0, 0],
  aligned: [0, 0], align: [0, 0], 'align*': [0, 0], gathered: [0, 0], smallmatrix: [0, 0],
};

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '%') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (/\s/.test(ch)) {
      const s = i;
      while (i < src.length && /\s/.test(src[i]!)) i++;
      out.push({ kind: 'space', text: ' ', span: { start: s, end: i } });
      continue;
    }
    if (ch === '\\') {
      const s = i;
      i++;
      if (i >= src.length) { out.push({ kind: 'cmd', text: '\\', span: { start: s, end: i } }); break; }
      if (/[A-Za-z]/.test(src[i]!)) {
        while (i < src.length && /[A-Za-z]/.test(src[i]!)) i++;
        if (src[i] === '*' && src.slice(s + 1, i) === 'operatorname') i++;
      } else i += src.codePointAt(i)! > 0xffff ? 2 : 1;
      out.push({ kind: 'cmd', text: src.slice(s, i), span: { start: s, end: i } });
      continue;
    }
    const cp = src.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    out.push({ kind: 'char', text: src.slice(i, i + len), span: { start: i, end: i + len } });
    i += len;
  }
  out.push({ kind: 'eof', text: '', span: { start: src.length, end: src.length } });
  return out;
}

const MAX_EXPANSIONS = 2000;
/** Deepest nesting of groups and commands; past it the rest of the input is dropped. */
export const MAX_DEPTH = 120;

export function parse(src: string): ParseResult {
  return new Parser(src).run();
}

class Parser {
  private readonly src: string;
  private toks: Token[];
  private pos = 0;
  private readonly errors: ParseError[] = [];
  private readonly macros = new Map<string, Macro>();
  private expansions = 0;
  private depth = 0;
  /** set once the nesting limit is hit: the rest of the input is skipped */
  private aborted = false;

  constructor(src: string) {
    this.src = src;
    this.toks = tokenize(src);
  }

  run(): ParseResult {
    const nodes = this.list(new Set());
    while (this.peek().kind !== 'eof') {
      const t = this.next();
      this.error(t.text === '}' ? 'unmatched closing brace' : `unexpected ${t.text}`, t.span);
      nodes.push(...this.list(new Set()));
    }
    return { nodes, errors: this.errors };
  }

  private error(message: string, span: Span): Node {
    if (!this.aborted) this.errors.push({ message, span });
    return { type: 'error', message, source: this.src.slice(span.start, span.end), span };
  }

  /** Next token with macros expanded and spaces skipped. */
  private peek(): Token {
    for (;;) {
      const t = this.toks[this.pos]!;
      if (t.kind === 'space') { this.pos++; continue; }
      if (t.kind === 'cmd' && this.macros.has(t.text)) { this.expand(t); continue; }
      return t;
    }
  }

  private next(): Token {
    const t = this.peek();
    if (t.kind !== 'eof') this.pos++;
    return t;
  }

  private rawNext(): Token {
    const t = this.toks[this.pos]!;
    if (t.kind !== 'eof') this.pos++;
    return t;
  }

  private expand(t: Token): void {
    const m = this.macros.get(t.text)!;
    this.pos++;
    if (++this.expansions > MAX_EXPANSIONS) {
      this.macros.delete(t.text);
      this.toks.splice(this.pos, 0, { kind: 'cmd', text: '\\kerfmark@loop', span: t.span });
      return;
    }
    const args: Token[][] = [];
    for (let i = 0; i < m.args; i++) args.push(this.rawArg());
    const body: Token[] = [];
    for (let k = 0; k < m.body.length; k++) {
      const b = m.body[k]!;
      const nb = m.body[k + 1];
      if (b.text === '#' && nb && /^[1-9]$/.test(nb.text)) {
        body.push(...(args[Number(nb.text) - 1] ?? []));
        k++;
      } else body.push({ ...b, span: t.span });
    }
    this.toks.splice(this.pos, 0, ...body);
  }

  /** One unexpanded argument: a single token or the tokens inside a brace group. */
  private rawArg(): Token[] {
    let t = this.rawNext();
    while (t.kind === 'space') t = this.rawNext();
    if (t.text !== '{') return t.kind === 'eof' ? [] : [t];
    const out: Token[] = [];
    let depth = 1;
    for (;;) {
      const u = this.rawNext();
      if (u.kind === 'eof') { this.error('missing } in macro argument', t.span); return out; }
      if (u.text === '{') depth++;
      if (u.text === '}' && --depth === 0) return out;
      out.push(u);
    }
  }

  /** Counts one level of nesting; past MAX_DEPTH reports once and skips to the end. */
  private enter(span: Span): boolean {
    this.depth++;
    if (this.aborted) return false;
    if (this.depth <= MAX_DEPTH) return true;
    this.error(`formula nested more than ${MAX_DEPTH} levels deep`, { start: span.start, end: this.src.length });
    this.aborted = true;
    this.pos = this.toks.length - 1;
    return false;
  }

  private list(stops: Set<string>): Node[] {
    const out: Node[] = [];
    if (!this.enter(this.toks[this.pos]!.span)) { this.depth--; return out; }
    try {
      return this.listBody(stops, out);
    } finally {
      this.depth--;
    }
  }

  private listBody(stops: Set<string>, out: Node[]): Node[] {
    for (;;) {
      const t = this.peek();
      if (t.kind === 'eof' || t.text === '}' || stops.has(t.text)) return out;
      if (t.text === '^' || t.text === '_' || t.text === "'") {
        this.scripts(out);
        continue;
      }
      if (t.text === '\\over' || t.text === '\\choose' || t.text === '\\atop') {
        this.next();
        const den = this.list(stops);
        const binom = t.text === '\\choose';
        const span = { start: out[0]?.span.start ?? t.span.start, end: den.at(-1)?.span.end ?? t.span.end };
        return [{ type: 'frac', num: out, den, rule: t.text === '\\over', left: binom ? 0x28 : 0, right: binom ? 0x29 : 0, style: null, span }];
      }
      const n = this.atom();
      if (n) out.push(n);
    }
  }

  private scripts(out: Node[]): void {
    const start = this.peek().span.start;
    let base = out.pop() ?? null;
    if (base && base.type === 'scripts' && base.sup === null && base.sub === null) base = base.base;
    let node: Extract<Node, { type: 'scripts' }>;
    if (base && base.type === 'scripts') node = base;
    else node = { type: 'scripts', base, sup: null, sub: null, span: { start: base?.span.start ?? start, end: start } };
    for (;;) {
      const t = this.peek();
      if (t.text === "'") {
        this.next();
        const prime: Node = { type: 'atom', cls: 'ord', cp: 0x2032, variant: 'normal', span: t.span };
        node.sup = node.sup ? [prime, ...node.sup] : [prime];
        node.span.end = t.span.end;
        continue;
      }
      if (t.text !== '^' && t.text !== '_') break;
      this.next();
      const which = t.text === '^' ? 'sup' : 'sub';
      if (node[which] && !(which === 'sup' && node.sup?.every((p) => p.type === 'atom' && p.cp === 0x2032))) {
        this.error(`double ${which === 'sup' ? 'superscript' : 'subscript'}`, t.span);
      }
      const arg = this.argument(t);
      node[which] = which === 'sup' && node.sup ? [...node.sup, ...arg] : arg;
      node.span.end = arg.at(-1)?.span.end ?? t.span.end;
    }
    out.push(node);
  }

  /** A required argument: a brace group or one atom. */
  private argument(after: Token): Node[] {
    const t = this.peek();
    if (t.kind === 'eof' || t.text === '}' || t.text === '&' || t.text === '\\\\') {
      return [this.error(`missing argument after ${after.text}`, after.span)];
    }
    if (t.text === '{') return this.group();
    const n = this.atom();
    return n ? [n] : [];
  }

  private group(): Node[] {
    const open = this.next();
    const body = this.list(new Set());
    if (this.peek().text !== '}') this.error('missing closing brace', open.span);
    else this.next();
    return body;
  }

  private optional(): Node[] | null {
    if (this.peek().text !== '[') return null;
    this.next();
    const body = this.list(new Set([']']));
    if (this.peek().text === ']') this.next();
    else this.error('missing ] for optional argument', this.peek().span);
    return body;
  }

  /** Raw text of a brace group, for \text and environment names. */
  private textArg(): { text: string; span: Span } {
    let t = this.rawNext();
    while (t.kind === 'space') t = this.rawNext();
    if (t.text !== '{') return { text: t.text, span: t.span };
    let depth = 1;
    let text = '';
    const start = t.span.end;
    let end = start;
    for (;;) {
      const u = this.rawNext();
      if (u.kind === 'eof') { this.error('missing closing brace', t.span); break; }
      if (u.text === '{') depth++;
      if (u.text === '}' && --depth === 0) break;
      if (u.text === '{' || u.text === '}') continue;
      text += u.kind === 'cmd' && u.text.length === 2 ? u.text.slice(1) : u.text;
      end = u.span.end;
    }
    return { text, span: { start, end } };
  }

  /** \text{...}: raw text, with $...$ inside parsed as math again. */
  private textWithMath(cmd: Span, variant: MathVariant): Node {
    let t = this.rawNext();
    while (t.kind === 'space') t = this.rawNext();
    if (t.text !== '{') return { type: 'text', text: t.text, variant, span: { start: cmd.start, end: t.span.end } };
    const parts: Node[] = [];
    let depth = 1;
    let text = '';
    let textStart = t.span.end;
    const flush = (end: number): void => {
      if (text) parts.push({ type: 'text', text, variant, span: { start: textStart, end } });
      text = '';
    };
    let end = t.span.end;
    for (;;) {
      const u = this.rawNext();
      if (u.kind === 'eof') { this.error('missing closing brace', t.span); break; }
      end = u.span.end;
      if (u.text === '{') { depth++; continue; }
      if (u.text === '}') { if (--depth === 0) break; continue; }
      if (u.kind === 'char' && u.text === '$') {
        flush(u.span.start);
        const body = this.list(new Set(['$']));
        const close = this.peek();
        if (close.text === '$') this.next();
        else this.error('missing $ to end math inside \\text', u.span);
        parts.push({ type: 'group', cls: 'ord', body, textMath: true, span: { start: u.span.start, end: close.span.end } });
        textStart = this.toks[this.pos]!.span.start;
        continue;
      }
      if (!text) textStart = u.span.start;
      text += u.kind === 'cmd' && u.text.length === 2 ? u.text.slice(1) : u.text;
    }
    flush(end);
    const span = { start: cmd.start, end };
    if (parts.length === 1 && parts[0]!.type === 'text') return { ...parts[0]!, span };
    return { type: 'group', cls: 'ord', body: parts, span };
  }

  private delimiter(after: Token): number {
    const t = this.next();
    const cp = DELIMS[t.text];
    if (cp === undefined) {
      this.error(`${t.text || 'end of input'} is not a delimiter after ${after.text}`, t.span);
      return 0;
    }
    return cp;
  }

  private atom(): Node | null {
    const at = this.peek().span;
    if (!this.enter(at)) { this.depth--; return null; }
    try {
      return this.atomBody();
    } finally {
      this.depth--;
    }
  }

  private atomBody(): Node | null {
    const t = this.next();
    const span = t.span;
    if (t.text === '{') {
      this.pos--;
      const body = this.group();
      return { type: 'group', cls: 'ord', body, span: { start: span.start, end: body.at(-1)?.span.end ?? span.end } };
    }
    if (t.kind === 'char') {
      if (t.text === '&' || t.text === '#') return this.error(`unexpected ${t.text}`, span);
      if (t.text === '~') return { type: 'space', em: 0.25, mu: 0, span };
      const [cp, cls] = charClass(t.text);
      const italic = /[A-Za-z]/.test(t.text) || (cp >= 0x3b1 && cp <= 0x3c9);
      return { type: 'atom', cls, cp, variant: italic ? 'italic' : 'normal', span };
    }
    const name = t.text.slice(1);
    if (t.text === '\\kerfmark@loop') return this.error('macro expansion limit reached (recursive \\newcommand?)', span);
    if (t.text === '\\\\') return this.error('\\\\ is only allowed inside an environment', span);
    const sym = SYMBOLS[name];
    if (sym) {
      const [cp, cls] = sym;
      const lowerGreek = cp >= 0x3b1 && cp <= 0x3f5;
      return { type: 'atom', cls, cp, variant: lowerGreek || cp === 0x2202 ? 'italic' : 'normal', span };
    }
    const sp = SPACES[name];
    if (sp) return { type: 'space', em: sp[0], mu: sp[1], span };
    const big = BIG_OPS[name];
    if (big) return { type: 'op', cp: big[0], name, limits: this.limitsModifier(), displayLimits: big[1], span };
    const named = NAMED_OPS[name];
    if (named !== undefined) return { type: 'op', cp: null, name: name.replace(/^lim(sup|inf)$/, 'lim $1'), limits: this.limitsModifier(), displayLimits: named, span };
    const acc = ACCENTS[name];
    if (acc) {
      const body = this.argument(t);
      return { type: 'accent', cp: acc[0], stretchy: acc[1], body, span: { start: span.start, end: body.at(-1)?.span.end ?? span.end } };
    }
    const variant = FONT_CMDS[name];
    if (variant !== undefined) {
      const body = this.argument(t);
      const restyle = (ns: Node[]): void => {
        for (const n of ns) {
          if (n.type === 'atom' && (n.variant === 'italic' || n.variant === 'normal')) {
            const isLetter = (n.cp >= 0x41 && n.cp <= 0x5a) || (n.cp >= 0x61 && n.cp <= 0x7a);
            const isGreek = n.cp >= 0x391 && n.cp <= 0x3f5;
            const isDigit = n.cp >= 0x30 && n.cp <= 0x39;
            if (isLetter || isDigit || (isGreek && variant !== 'double-struck' && variant !== 'script')) {
              n.variant = variant === 'normal' && isGreek ? 'normal' : variant;
            }
          } else if (n.type === 'group') restyle(n.body);
          else if (n.type === 'scripts' && n.base) restyle([n.base]);
        }
      };
      restyle(body);
      return { type: 'group', cls: 'ord', body, span: { start: span.start, end: body.at(-1)?.span.end ?? span.end } };
    }
    switch (name) {
      case 'frac': case 'dfrac': case 'tfrac': case 'binom': case 'dbinom': case 'tbinom': case 'cfrac': {
        const num = this.argument(t);
        const den = this.argument(t);
        const binom = name.endsWith('binom');
        const style: Style | null = name[0] === 'd' || name === 'cfrac' ? 'D' : name[0] === 't' ? 'T' : null;
        return { type: 'frac', num, den, rule: !binom, left: binom ? 0x28 : 0, right: binom ? 0x29 : 0, style, span: { start: span.start, end: den.at(-1)?.span.end ?? span.end } };
      }
      case 'sqrt': {
        const index = this.optional();
        const body = this.argument(t);
        return { type: 'sqrt', body, index, span: { start: span.start, end: body.at(-1)?.span.end ?? span.end } };
      }
      case 'left': return this.leftRight(t);
      case 'right': case 'middle': return this.error(`\\${name} without matching \\left`, span);
      case 'limits': case 'nolimits': case 'displaylimits':
        return this.error(`\\${name} must follow an operator`, span);
      case 'overline': case 'underline': {
        const body = this.argument(t);
        return { type: 'bar', over: name === 'overline', body, span };
      }
      case 'overbrace': case 'underbrace': {
        const body = this.argument(t);
        return { type: 'brace', over: name === 'overbrace', body, span };
      }
      case 'text': case 'textrm': case 'textit': case 'textbf': case 'mbox': case 'textsf': case 'texttt': {
        const v: MathVariant = name === 'textit' ? 'italic' : name === 'textbf' ? 'bold' : name === 'textsf' ? 'sans-serif' : name === 'texttt' ? 'monospace' : 'normal';
        return this.textWithMath(span, v);
      }
      case 'operatorname': case 'operatorname*': {
        const { text } = this.textArg();
        return { type: 'op', cp: null, name: text, limits: this.limitsModifier(), displayLimits: name.endsWith('*'), span };
      }
      case 'phantom': case 'hphantom': case 'vphantom': {
        const body = this.argument(t);
        return { type: 'phantom', body, mode: name === 'phantom' ? 'full' : name === 'hphantom' ? 'h' : 'v', span };
      }
      case 'displaystyle': return { type: 'style', style: 'D', span };
      case 'textstyle': return { type: 'style', style: 'T', span };
      case 'scriptstyle': return { type: 'style', style: 'S', span };
      case 'scriptscriptstyle': return { type: 'style', style: 'SS', span };
      case 'mathop': case 'mathbin': case 'mathrel': case 'mathopen': case 'mathclose': case 'mathpunct': case 'mathord': case 'mathinner': {
        const body = this.argument(t);
        return { type: 'group', cls: name.slice(4) as AtomClass, body, span };
      }
      case 'not': {
        const n = this.atom();
        return { type: 'group', cls: 'rel', body: [{ type: 'atom', cls: 'ord', cp: 0x338, variant: 'normal', span }, ...(n ? [n] : [])], span };
      }
      case 'begin': return this.environment(t);
      case 'end': return this.error('\\end without matching \\begin', span);
      case 'newcommand': case 'renewcommand': return this.newcommand(t);
      case 'hspace': case 'kern': case 'mkern': case 'mskip': case 'hskip': {
        const { text } = this.textArg();
        const m = /^\s*(-?[\d.]+)\s*(em|ex|pt|mu)\s*$/.exec(text);
        if (!m) return this.error(`cannot read the length "${text}"`, span);
        const v = Number(m[1]);
        const unit = m[2];
        const em = unit === 'em' ? v : unit === 'ex' ? v * 0.45 : unit === 'pt' ? v / 10 : 0;
        return { type: 'space', em, mu: unit === 'mu' ? v : 0, span };
      }
    }
    const bs = BIG_SIZES[name];
    if (bs) return { type: 'bigdelim', cp: this.delimiter(t), size: bs[0], cls: bs[1], span };
    return this.error(`unknown command ${t.text}`, span);
  }

  private limitsModifier(): 'auto' | 'limits' | 'nolimits' {
    const u = this.peek().text;
    if (u === '\\limits') { this.next(); return 'limits'; }
    if (u === '\\nolimits') { this.next(); return 'nolimits'; }
    if (u === '\\displaylimits') { this.next(); }
    return 'auto';
  }

  private newcommand(t: Token): Node | null {
    const nameTok = this.rawArg();
    const target = nameTok[0];
    if (!target || target.kind !== 'cmd' || nameTok.length !== 1) {
      return this.error('\\newcommand needs a command name such as \\foo', t.span);
    }
    let args = 0;
    let u = this.toks[this.pos]!;
    while (u.kind === 'space') u = this.toks[++this.pos]!;
    if (u.text === '[') {
      this.pos++;
      const n = this.rawNext();
      args = Number(n.text);
      if (!Number.isInteger(args) || args < 0 || args > 9) return this.error('macro argument count must be 0 to 9', n.span);
      if (this.rawNext().text !== ']') return this.error('missing ] after argument count', n.span);
    }
    const body = this.rawArg();
    this.macros.set(target.text, { args, body });
    return null;
  }

  private leftRight(t: Token): Node {
    const delims = [this.delimiter(t)];
    const parts: Node[][] = [];
    for (;;) {
      parts.push(this.list(new Set(['\\right', '\\middle'])));
      const u = this.peek();
      if (u.text === '\\middle') { this.next(); delims.push(this.delimiter(u)); continue; }
      if (u.text === '\\right') { this.next(); delims.push(this.delimiter(u)); return { type: 'leftright', delims, parts, span: { start: t.span.start, end: u.span.end } }; }
      this.error('\\left without matching \\right', t.span);
      delims.push(0);
      return { type: 'leftright', delims, parts, span: { start: t.span.start, end: u.span.start } };
    }
  }

  private environment(t: Token): Node {
    const { text: env, span: envSpan } = this.textArg();
    const delims = ENVIRONMENTS[env];
    if (!delims) {
      const err = this.error(`unknown environment ${env}`, { start: t.span.start, end: envSpan.end + 1 });
      this.skipTo(env);
      return err;
    }
    let align: string[] = [];
    if (env === 'array') align = this.textArg().text.replace(/[^lcr]/g, '').split('');
    const rows: Node[][][] = [];
    let row: Node[][] = [];
    for (;;) {
      row.push(this.list(new Set(['&', '\\\\', '\\end'])));
      const u = this.next();
      if (u.text === '&') continue;
      if (u.text === '\\\\') { rows.push(row); row = []; continue; }
      if (u.text === '\\end') {
        const close = this.textArg();
        if (close.text !== env) this.error(`\\begin{${env}} ended by \\end{${close.text}}`, close.span);
        if (row.length > 1 || (row[0]?.length ?? 0) > 0) rows.push(row);
        break;
      }
      this.error(`missing \\end{${env}}`, t.span);
      if (u.kind !== 'eof') this.pos--; // leave the } for the enclosing group
      rows.push(row);
      break;
    }
    if (env === 'cases') align = ['l', 'l'];
    else if (env.startsWith('align')) align = ['r', 'l'];
    else if (env === 'gathered') align = ['c'];
    return { type: 'array', env, rows, align, left: delims[0], right: delims[1], span: { start: t.span.start, end: this.toks[this.pos - 1]?.span.end ?? t.span.end } };
  }

  private skipTo(env: string): void {
    for (;;) {
      const u = this.rawNext();
      if (u.kind === 'eof') return;
      if (u.text === '\\end') { const c = this.textArg(); if (c.text === env) return; }
    }
  }
}
