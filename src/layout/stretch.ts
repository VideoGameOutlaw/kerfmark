// Stretchy glyphs: size variants first, then glyph assemblies built from parts
// with connector overlaps, as the OpenType MATH MathVariants table describes.
import { hpack, kern, vplace, type Box, type GlyphBox } from '../box.ts';
import type { MathFont } from '../font/data.ts';
import type { GlyphPart } from '../font/math-table.ts';

export function glyphBox(font: MathFont, gid: number, scale: number, cp: number): GlyphBox {
  const g = font.glyph(gid);
  return { kind: 'glyph', gid, cp, scale, width: g.advance * scale, height: g.height * scale, depth: g.depth * scale };
}

export interface Assembly {
  /** parts in order (bottom to top, or left to right) with repeats expanded */
  parts: GlyphPart[];
  /** overlaps[i] is the overlap between parts[i] and parts[i + 1], in font units */
  overlaps: number[];
  /** total length in font units */
  length: number;
}

/**
 * Chooses how many times to repeat the extenders and how much to overlap the
 * connectors so that the assembly reaches `target` (font units). Overlaps never
 * go below minOverlap nor beyond the shorter of the two connectors; within that
 * range they are shrunk evenly so the result is as close to the target as allowed.
 */
export function assemble(parts: GlyphPart[], target: number, minOverlap: number): Assembly {
  const extenders = parts.filter((p) => p.extender).length;
  let repeats = 0;
  for (;;) {
    const seq: GlyphPart[] = [];
    for (const p of parts) {
      if (p.extender) for (let i = 0; i < repeats; i++) seq.push(p);
      else seq.push(p);
    }
    const joints = seq.length - 1;
    const caps: number[] = [];
    for (let i = 0; i < joints; i++) {
      const a = seq[i]!, b = seq[i + 1]!;
      caps.push(Math.max(minOverlap, Math.min(a.endConnector, b.startConnector)));
    }
    const full = seq.reduce((s, p) => s + p.fullAdvance, 0);
    const longest = full - joints * minOverlap;
    if (longest >= target || extenders === 0 || repeats > 200) {
      // Water-fill the surplus over the joints, respecting each joint's capacity.
      let surplus = Math.max(0, longest - target);
      const overlaps = caps.map(() => minOverlap);
      let open = caps.map((c) => c > minOverlap);
      while (surplus > 1e-9 && open.some((o) => o)) {
        const n = open.filter((o) => o).length;
        const share = surplus / n;
        overlaps.forEach((o, i) => {
          if (!open[i]) return;
          const room = caps[i]! - o;
          const add = Math.min(room, share);
          overlaps[i] = o + add;
          surplus -= add;
        });
        open = overlaps.map((o, i) => caps[i]! - o > 1e-9);
      }
      const length = full - overlaps.reduce((s, o) => s + o, 0);
      return { parts: seq, overlaps, length };
    }
    repeats++;
  }
}

/** A delimiter (or radical sign) at least `size` em tall (height + depth). */
export function verticalGlyph(font: MathFont, cp: number, size: number, scale: number): { box: Box; italic: number } {
  const gid = font.glyphId(cp);
  if (gid === undefined) return { box: kern(0), italic: 0 };
  const c = font.construction(gid, true);
  const em = font.em;
  const base = glyphBox(font, gid, scale, cp);
  if (!c || base.height + base.depth >= size) return { box: base, italic: font.glyph(gid).italic * scale };
  for (const v of c.variants) {
    if ((v.advance / em) * scale >= size) {
      return { box: glyphBox(font, v.gid, scale, cp), italic: font.glyph(v.gid).italic * scale };
    }
  }
  if (!c.assembly) {
    const last = c.variants.at(-1);
    const g = last ? last.gid : gid;
    return { box: glyphBox(font, g, scale, cp), italic: font.glyph(g).italic * scale };
  }
  const asm = assemble(c.assembly.parts, (size / scale) * em, font.minConnectorOverlap * em);
  const children: { box: Box; x: number; y: number }[] = [];
  let y = 0;
  asm.parts.forEach((p, i) => {
    const g = font.glyph(p.gid);
    const box = glyphBox(font, p.gid, scale, cp);
    // the part's bottom edge sits at the cursor
    children.push({ box, x: 0, y: y - g.yMin * scale });
    y += (p.fullAdvance - (asm.overlaps[i] ?? 0)) * scale / em;
  });
  const v = vplace(children, 'assembly');
  // Report exact assembly extent: the part outlines may not reach their advance.
  v.depth = 0;
  v.height = (asm.length * scale) / em;
  return { box: v, italic: (c.assembly.italic / em) * scale };
}

/** A horizontally stretchy glyph at least `width` em wide (wide accents, braces). */
export function horizontalGlyph(font: MathFont, cp: number, width: number, scale: number): Box {
  const gid = font.glyphId(cp);
  if (gid === undefined) return kern(0);
  const c = font.construction(gid, false);
  const em = font.em;
  const base = glyphBox(font, gid, scale, cp);
  const g0 = font.glyph(gid);
  if (!c || (g0.xMax - g0.xMin) * scale >= width) return base;
  for (const v of c.variants) {
    if ((v.advance / em) * scale >= width) return glyphBox(font, v.gid, scale, cp);
  }
  if (!c.assembly) {
    const last = c.variants.at(-1);
    return glyphBox(font, last ? last.gid : gid, scale, cp);
  }
  const asm = assemble(c.assembly.parts, (width / scale) * em, font.minConnectorOverlap * em);
  const children: { box: Box; x: number; y: number }[] = [];
  let x = 0;
  asm.parts.forEach((p, i) => {
    children.push({ box: glyphBox(font, p.gid, scale, cp), x, y: 0 });
    x += (p.fullAdvance - (asm.overlaps[i] ?? 0)) * scale / em;
  });
  const v = vplace(children, 'assembly');
  v.width = (asm.length * scale) / em;
  return hpack([v], 'hstretch');
}
