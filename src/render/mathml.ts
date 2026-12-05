// Presentation MathML from the parse tree, for screen readers and copy-paste.
import type { Node, Style } from '../parser.ts';
import { mathAlphanumeric } from '../symbols.ts';
import { escapeXml as esc } from './svg.ts';

/** Spacing forms of the combining accents, as MathML expects inside <mo>. */
const SPACING_ACCENT: Record<number, number> = {
  0x302: 0x5e, 0x303: 0x7e, 0x304: 0xaf, 0x307: 0x2d9, 0x308: 0xa8, 0x30c: 0x2c7, 0x306: 0x2d8,
  0x301: 0xb4, 0x300: 0x60, 0x30a: 0x2da, 0x20d7: 0x2192, 0x20d6: 0x2190,
};

const STYLE_ATTRS: Record<Style, string> = {
  D: 'displaystyle="true" scriptlevel="0"', T: 'displaystyle="false" scriptlevel="0"',
  S: 'displaystyle="false" scriptlevel="1"', SS: 'displaystyle="false" scriptlevel="2"',
};

function row(nodes: Node[]): string {
  // A style command applies to the rest of its list.
  const at = nodes.findIndex((n) => n.type === 'style');
  if (at >= 0) {
    const st = nodes[at] as Extract<Node, { type: 'style' }>;
    const rest = `<mstyle ${STYLE_ATTRS[st.style]}>${row(nodes.slice(at + 1))}</mstyle>`;
    return at === 0 ? rest : `<mrow>${nodes.slice(0, at).map(node).join('')}${rest}</mrow>`;
  }
  const parts = nodes.map(node).filter((s) => s !== '');
  return parts.length === 1 ? parts[0]! : `<mrow>${parts.join('')}</mrow>`;
}

function ch(cp: number): string { return esc(String.fromCodePoint(cp)); }

const isPrime = (cp: number): boolean => cp >= 0x2032 && cp <= 0x2037;

/** munderover for operators whose limits go above and below. */
function limitsOf(base: Node | null): 'under' | 'movable' | null {
  if (!base) return null;
  if (base.type === 'brace') return 'under';
  if (base.type !== 'op' || base.limits === 'nolimits') return null;
  if (base.limits === 'limits') return 'under';
  return base.displayLimits ? 'movable' : null;
}

function node(n: Node): string {
  switch (n.type) {
    case 'atom': {
      const c = ch(mathAlphanumeric(n.cp, n.variant));
      if (n.cls === 'ord' && !isPrime(n.cp)) return /^[0-9]$/.test(c) ? `<mn>${c}</mn>` : `<mi>${c}</mi>`;
      return `<mo>${c}</mo>`;
    }
    case 'group': {
      const first = n.body[0];
      if (n.cls === 'rel' && first?.type === 'atom' && first.cp === 0x338) {
        // \not: the relation followed by the combining long solidus overlay.
        const rel = n.body[1];
        return rel?.type === 'atom' ? `<mo>${ch(rel.cp)}&#x338;</mo>` : '<mo>&#x338;</mo>';
      }
      return row(n.body);
    }
    case 'scripts': {
      let base = n.base ? node(n.base) : '<mrow></mrow>';
      const lim = limitsOf(n.base);
      if (lim === 'movable') base = base.replace(/^<mo( largeop="true")?>/, (_m, l: string | undefined) => `<mo${l ?? ''} movablelimits="true">`);
      if (lim === 'under' && n.base?.type === 'op') base = base.replace(/^<mo( largeop="true")?>/, (_m, l: string | undefined) => `<mo${l ?? ''} movablelimits="false">`);
      const [two, sub, sup] = lim ? ['munderover', 'munder', 'mover'] : ['msubsup', 'msub', 'msup'];
      if (n.sup && n.sub) return `<${two}>${base}${row(n.sub)}${row(n.sup)}</${two}>`;
      if (n.sup) return `<${sup}>${base}${row(n.sup)}</${sup}>`;
      return `<${sub}>${base}${row(n.sub ?? [])}</${sub}>`;
    }
    case 'frac': {
      let f = `<mfrac${n.rule ? '' : ' linethickness="0"'}>${row(n.num)}${row(n.den)}</mfrac>`;
      if (n.style) f = `<mstyle ${STYLE_ATTRS[n.style]}>${f}</mstyle>`;
      return n.left ? `<mrow><mo>${ch(n.left)}</mo>${f}<mo>${ch(n.right)}</mo></mrow>` : f;
    }
    case 'sqrt': return n.index ? `<mroot>${row(n.body)}${row(n.index)}</mroot>` : `<msqrt>${row(n.body)}</msqrt>`;
    case 'leftright': {
      let s = '<mrow>';
      n.delims.forEach((d, i) => {
        if (d) s += `<mo fence="true" stretchy="true">${ch(d)}</mo>`;
        if (n.parts[i]) s += row(n.parts[i]);
      });
      return s + '</mrow>';
    }
    case 'bigdelim': return n.cp ? `<mo>${ch(n.cp)}</mo>` : '';
    case 'op': {
      if (n.cp !== null) return `<mo largeop="true">${ch(n.cp)}</mo>`;
      return n.displayLimits ? `<mo>${esc(n.name)}</mo>` : `<mi>${esc(n.name)}</mi>`;
    }
    case 'accent': {
      const a = SPACING_ACCENT[n.cp] ?? n.cp;
      return `<mover accent="true">${row(n.body)}<mo stretchy="${n.stretchy}">${ch(a)}</mo></mover>`;
    }
    case 'bar': return n.over ? `<mover accent="true">${row(n.body)}<mo>&#x203E;</mo></mover>` : `<munder accentunder="true">${row(n.body)}<mo>_</mo></munder>`;
    case 'brace': return n.over ? `<mover accent="true">${row(n.body)}<mo stretchy="true">&#x23DE;</mo></mover>` : `<munder accentunder="true">${row(n.body)}<mo stretchy="true">&#x23DF;</mo></munder>`;
    case 'array': {
      const names: Record<string, string> = { l: 'left', c: 'center', r: 'right' };
      const cols = Math.max(0, ...n.rows.map((r) => r.length));
      const aligned = n.env.startsWith('align');
      const align = n.align.length
        ? Array.from({ length: cols }, (_, j) => names[n.align[aligned ? j % 2 : Math.min(j, n.align.length - 1)] ?? 'c']).join(' ')
        : '';
      const attrs = align && !/^(center ?)+$/.test(align) ? ` columnalign="${align}"` : '';
      const t = `<mtable${attrs}>${n.rows.map((r) => `<mtr>${r.map((c) => `<mtd>${row(c)}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
      if (!n.left && !n.right) return t;
      return `<mrow>${n.left ? `<mo>${ch(n.left)}</mo>` : ''}${t}${n.right ? `<mo>${ch(n.right)}</mo>` : ''}</mrow>`;
    }
    case 'text': return n.variant === 'normal' ? `<mtext>${esc(n.text)}</mtext>` : `<mtext mathvariant="${n.variant}">${esc(n.text)}</mtext>`;
    case 'space': return `<mspace width="${(n.em + n.mu / 18).toFixed(3)}em"/>`;
    case 'phantom': {
      const p = `<mphantom>${row(n.body)}</mphantom>`;
      if (n.mode === 'h') return `<mpadded height="0" depth="0">${p}</mpadded>`;
      if (n.mode === 'v') return `<mpadded width="0">${p}</mpadded>`;
      return p;
    }
    case 'style': return '';
    case 'error': return `<merror><mtext>${esc(n.source)}</mtext></merror>`;
  }
}

export function toMathML(nodes: Node[], display: boolean): string {
  return `<math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ''}>${row(nodes)}</math>`;
}
