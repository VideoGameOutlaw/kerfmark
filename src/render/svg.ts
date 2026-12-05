// Box tree to SVG with glyph outlines as paths. Each glyph used is defined
// once in <defs> and placed with <use>, so viewers need no font.
import type { Box } from '../box.ts';
import type { MathFont } from '../font/data.ts';

export interface SvgOptions {
  /** CSS pixels per em (default 32) */
  fontSize?: number;
  /** id prefix so several SVGs can share one document (default "km") */
  idPrefix?: string;
  /** fill colour (default currentColor) */
  color?: string;
  /** padding around the ink box in em (default 0.1) */
  padding?: number;
  ariaLabel?: string;
  /** emit data-box attributes on hlist, vlist and kern boxes for inspectors */
  inspect?: boolean;
}

/** A positioned box in em, y measured downward from the formula baseline. */
export interface PlacedBox {
  id: number;
  parent: number;
  kind: Box['kind'];
  role: string;
  x: number;
  /** top edge */
  y: number;
  width: number;
  height: number;
  depth: number;
}

/** Walks the tree and reports every box with its absolute position. */
export function placeBoxes(root: Box): PlacedBox[] {
  const out: PlacedBox[] = [];
  const walk = (b: Box, x: number, baseline: number, parent: number): void => {
    const id = out.length;
    out.push({ id, parent, kind: b.kind, role: b.role ?? '', x, y: baseline - b.height, width: b.width, height: b.height, depth: b.depth });
    if (b.kind === 'hlist') {
      let cx = x;
      b.children.forEach((c, i) => {
        walk(c, cx, baseline - (b.shifts[i] ?? 0), id);
        cx += c.width;
      });
    } else if (b.kind === 'vlist') {
      for (const c of b.children) walk(c.box, x + c.x, baseline - c.y, id);
    }
  };
  walk(root, 0, 0, -1);
  return out;
}

const fmt = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};

/** Characters XML 1.0 forbids (C0 controls other than tab, newline and return; lone surrogates; U+FFFE and U+FFFF). */
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export const escapeXml = (s: string): string =>
  s.replace(XML_INVALID, '\uFFFD').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface SvgResult {
  svg: string;
  /** dimensions in CSS pixels */
  width: number;
  height: number;
  /** distance from the top of the SVG to the formula baseline, in CSS pixels */
  baseline: number;
}

export function renderSvg(root: Box, font: MathFont, opts: SvgOptions = {}): SvgResult {
  const size = opts.fontSize ?? 32;
  const pad = opts.padding ?? 0.1;
  const prefix = opts.idPrefix ?? 'km';
  const defs = new Map<number, string>();
  const body: string[] = [];
  const unit = 1 / font.em;
  let id = 0;
  const walk = (b: Box, x: number, baseline: number, color: string | null): void => {
    const myId = id++;
    switch (b.kind) {
      case 'glyph': {
        if (!defs.has(b.gid)) defs.set(b.gid, font.glyph(b.gid).path);
        const fill = color ? ` fill="${color}"` : '';
        body.push(`<use href="#${prefix}${b.gid}" transform="translate(${fmt(x)} ${fmt(baseline)}) scale(${fmt(b.scale * unit * 1000)})"${fill}/>`);
        return;
      }
      case 'rule': {
        const fill = color ? ` fill="${color}"` : '';
        body.push(`<rect x="${fmt(x)}" y="${fmt(baseline - b.height)}" width="${fmt(b.width)}" height="${fmt(b.height + b.depth)}"${fill}/>`);
        return;
      }
      case 'kern':
        if (opts.inspect) body.push(`<rect data-box="${myId}" x="${fmt(Math.min(x, x + b.width))}" y="${fmt(baseline - 0.05)}" width="${fmt(Math.abs(b.width))}" height="0.1" fill="none"/>`);
        return;
      case 'hlist': {
        if (b.hidden) return;
        const c = b.color === 'error' ? '#c62828' : color;
        if (opts.inspect) body.push(`<g data-box="${myId}">`);
        let cx = x;
        b.children.forEach((ch, i) => {
          walk(ch, cx, baseline - (b.shifts[i] ?? 0), c);
          cx += ch.width;
        });
        if (b.color === 'error') {
          body.push(`<rect x="${fmt(x)}" y="${fmt(baseline - b.height - 0.04)}" width="${fmt(b.width)}" height="${fmt(b.height + b.depth + 0.08)}" fill="none" stroke="#c62828" stroke-width="0.03"/>`);
        }
        if (opts.inspect) body.push('</g>');
        return;
      }
      case 'vlist': {
        if (opts.inspect) body.push(`<g data-box="${myId}">`);
        for (const ch of b.children) walk(ch.box, x + ch.x, baseline - ch.y, color);
        if (opts.inspect) body.push('</g>');
        return;
      }
    }
  };
  walk(root, 0, 0, null);
  // The viewBox is in em; glyph paths are stored at 1000 units per em scale
  // relative to the font's own units, hence the factor above.
  // Negative spaces can give the root a negative width; the view box must not.
  const x0 = Math.min(0, root.width) - pad;
  const y0 = -root.height - pad;
  const w = Math.abs(root.width) + 2 * pad;
  const h = root.height + root.depth + 2 * pad;
  const defsSvg = [...defs].map(([gid, d]) => `<path id="${prefix}${gid}" d="${d}" transform="scale(0.001)"/>`).join('');
  const label = opts.ariaLabel === undefined ? '' : ` role="img" aria-label="${escapeXml(opts.ariaLabel)}"`;
  const color = opts.color ?? 'currentColor';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(w * size)}" height="${fmt(h * size)}" viewBox="${fmt(x0)} ${fmt(y0)} ${fmt(w)} ${fmt(h)}" fill="${escapeXml(color)}"${label} data-baseline="${fmt((root.height + pad) * size)}"><defs>${defsSvg}</defs>${body.join('')}</svg>`;
  return { svg, width: w * size, height: h * size, baseline: (root.height + pad) * size };
}
