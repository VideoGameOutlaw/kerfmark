// A small OpenType (sfnt) reader: table directory, head, hhea, maxp, cmap,
// hmtx, loca and glyf. It is used by the build script and the tests; the
// page itself only loads the compact data file the build script writes.

export class Reader {
  readonly view: DataView;
  pos: number;
  constructor(view: DataView, pos = 0) {
    this.view = view;
    this.pos = pos;
  }
  u8(): number { const v = this.view.getUint8(this.pos); this.pos += 1; return v; }
  i8(): number { const v = this.view.getInt8(this.pos); this.pos += 1; return v; }
  u16(): number { const v = this.view.getUint16(this.pos); this.pos += 2; return v; }
  i16(): number { const v = this.view.getInt16(this.pos); this.pos += 2; return v; }
  u32(): number { const v = this.view.getUint32(this.pos); this.pos += 4; return v; }
  tag(): string {
    let s = '';
    for (let i = 0; i < 4; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  at(pos: number): Reader { return new Reader(this.view, pos); }
}

export class FontFormatError extends Error {}

export interface TableRecord { offset: number; length: number }

export interface Contour { points: { x: number; y: number; on: boolean }[] }

export interface SfntFont {
  tables: Map<string, TableRecord>;
  view: DataView;
  unitsPerEm: number;
  numGlyphs: number;
  ascender: number;
  descender: number;
  /** code point to glyph id */
  cmap: Map<number, number>;
  advance(gid: number): number;
  leftSideBearing(gid: number): number;
  /** glyph bounding box in font units, or null for an empty glyph */
  bbox(gid: number): { xMin: number; yMin: number; xMax: number; yMax: number } | null;
  contours(gid: number): Contour[];
}

export function parseSfnt(bytes: Uint8Array): SfntFont {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const r = new Reader(view);
  const version = r.u32();
  if (version !== 0x00010000 && version !== 0x4f54544f) {
    throw new FontFormatError(`not an sfnt font (version 0x${version.toString(16)})`);
  }
  const numTables = r.u16();
  r.pos += 6;
  const tables = new Map<string, TableRecord>();
  for (let i = 0; i < numTables; i++) {
    const tag = r.tag();
    r.u32();
    const offset = r.u32();
    const length = r.u32();
    if (offset + length > bytes.byteLength) throw new FontFormatError(`table ${tag} runs past the end of the file`);
    tables.set(tag, { offset, length });
  }
  const need = (tag: string): TableRecord => {
    const t = tables.get(tag);
    if (!t) throw new FontFormatError(`missing required table ${tag}`);
    return t;
  };
  if (!tables.has('glyf')) throw new FontFormatError('only TrueType (glyf) outlines are supported');

  const head = r.at(need('head').offset);
  head.pos += 18;
  const unitsPerEm = head.u16();
  head.pos += 30;
  const indexToLocFormat = head.i16();

  const maxp = r.at(need('maxp').offset + 4);
  const numGlyphs = maxp.u16();

  const hhea = r.at(need('hhea').offset + 4);
  const ascender = hhea.i16();
  const descender = hhea.i16();
  hhea.pos = need('hhea').offset + 34;
  const numHMetrics = hhea.u16();

  const hmtxOff = need('hmtx').offset;
  const advance = (gid: number): number =>
    view.getUint16(hmtxOff + 4 * Math.min(gid, numHMetrics - 1));
  const leftSideBearing = (gid: number): number =>
    gid < numHMetrics
      ? view.getInt16(hmtxOff + 4 * gid + 2)
      : view.getInt16(hmtxOff + 4 * numHMetrics + 2 * (gid - numHMetrics));

  const locaOff = need('loca').offset;
  const glyfOff = need('glyf').offset;
  const glyphRange = (gid: number): [number, number] => {
    if (gid < 0 || gid >= numGlyphs) throw new FontFormatError(`glyph id ${gid} out of range`);
    if (indexToLocFormat === 0) {
      return [2 * view.getUint16(locaOff + 2 * gid), 2 * view.getUint16(locaOff + 2 * gid + 2)];
    }
    return [view.getUint32(locaOff + 4 * gid), view.getUint32(locaOff + 4 * gid + 4)];
  };

  const bbox = (gid: number) => {
    const [a, b] = glyphRange(gid);
    if (a === b) return null;
    const g = r.at(glyfOff + a + 2);
    return { xMin: g.i16(), yMin: g.i16(), xMax: g.i16(), yMax: g.i16() };
  };

  const contours = (gid: number, depth = 0): Contour[] => {
    if (depth > 8) throw new FontFormatError('composite glyph nesting too deep');
    const [a, b] = glyphRange(gid);
    if (a === b) return [];
    const g = r.at(glyfOff + a);
    const n = g.i16();
    g.pos += 8;
    if (n >= 0) return simpleGlyph(g, n);
    return compositeGlyph(g, (id) => contours(id, depth + 1));
  };

  return {
    tables, view, unitsPerEm, numGlyphs, ascender, descender,
    cmap: parseCmap(r.at(need('cmap').offset)),
    advance, leftSideBearing, bbox, contours,
  };
}

function simpleGlyph(g: Reader, n: number): Contour[] {
  const ends: number[] = [];
  for (let i = 0; i < n; i++) ends.push(g.u16());
  const count = n === 0 ? 0 : (ends[n - 1] ?? -1) + 1;
  const instrLen = g.u16();
  g.pos += instrLen;
  const flags: number[] = [];
  while (flags.length < count) {
    const f = g.u8();
    flags.push(f);
    if (f & 8) {
      let rep = g.u8();
      while (rep-- > 0) flags.push(f);
    }
  }
  const xs: number[] = [];
  const ys: number[] = [];
  let v = 0;
  for (const f of flags) {
    if (f & 2) v += f & 16 ? g.u8() : -g.u8();
    else if (!(f & 16)) v += g.i16();
    xs.push(v);
  }
  v = 0;
  for (const f of flags) {
    if (f & 4) v += f & 32 ? g.u8() : -g.u8();
    else if (!(f & 32)) v += g.i16();
    ys.push(v);
  }
  const out: Contour[] = [];
  let start = 0;
  for (const end of ends) {
    const points = [];
    for (let i = start; i <= end; i++) {
      points.push({ x: xs[i] ?? 0, y: ys[i] ?? 0, on: ((flags[i] ?? 0) & 1) === 1 });
    }
    out.push({ points });
    start = end + 1;
  }
  return out;
}

function compositeGlyph(g: Reader, load: (gid: number) => Contour[]): Contour[] {
  const out: Contour[] = [];
  for (;;) {
    const flags = g.u16();
    const gid = g.u16();
    let dx: number;
    let dy: number;
    if (flags & 1) { dx = g.i16(); dy = g.i16(); } else { dx = g.i8(); dy = g.i8(); }
    if (!(flags & 2)) throw new FontFormatError('point-matched composite glyphs are not supported');
    let a = 1, b = 0, c = 0, d = 1;
    const f2 = () => g.i16() / 16384;
    if (flags & 8) { a = d = f2(); }
    else if (flags & 0x40) { a = f2(); d = f2(); }
    else if (flags & 0x80) { a = f2(); b = f2(); c = f2(); d = f2(); }
    for (const ct of load(gid)) {
      out.push({
        points: ct.points.map((p) => ({ x: a * p.x + c * p.y + dx, y: b * p.x + d * p.y + dy, on: p.on })),
      });
    }
    if (!(flags & 0x20)) break;
  }
  return out;
}

function parseCmap(r: Reader): Map<number, number> {
  const base = r.pos;
  r.u16();
  const n = r.u16();
  let best = -1;
  let bestRank = -1;
  for (let i = 0; i < n; i++) {
    const platform = r.u16();
    const encoding = r.u16();
    const offset = r.u32();
    const format = r.view.getUint16(base + offset);
    const rank = format === 12 ? 2 : format === 4 && (platform === 3 || platform === 0) && encoding !== 0 ? 1 : 0;
    if (rank > bestRank && (format === 12 || format === 4)) { best = base + offset; bestRank = rank; }
  }
  if (best < 0) throw new FontFormatError('no usable cmap subtable (format 4 or 12)');
  const map = new Map<number, number>();
  const t = r.at(best);
  const format = t.u16();
  if (format === 12) {
    t.pos += 10;
    const groups = t.u32();
    for (let i = 0; i < groups; i++) {
      const start = t.u32(), end = t.u32(), gid = t.u32();
      for (let c = start; c <= end; c++) map.set(c, gid + c - start);
    }
    return map;
  }
  t.pos += 4;
  const segX2 = t.u16();
  const segs = segX2 / 2;
  const endsAt = best + 14;
  const startsAt = endsAt + segX2 + 2;
  const deltaAt = startsAt + segX2;
  const rangeAt = deltaAt + segX2;
  const v = r.view;
  for (let s = 0; s < segs; s++) {
    const end = v.getUint16(endsAt + 2 * s);
    const start = v.getUint16(startsAt + 2 * s);
    const delta = v.getInt16(deltaAt + 2 * s);
    const ro = v.getUint16(rangeAt + 2 * s);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let gid: number;
      if (ro === 0) gid = (c + delta) & 0xffff;
      else {
        const at = rangeAt + 2 * s + ro + 2 * (c - start);
        gid = v.getUint16(at);
        if (gid !== 0) gid = (gid + delta) & 0xffff;
      }
      if (gid !== 0) map.set(c, gid);
    }
  }
  return map;
}

/**
 * TrueType quadratic contours to a compact relative SVG path in font units,
 * with y flipped so that y grows downward.
 */
export function contoursToPath(contours: Contour[]): string {
  const parts: string[] = [];
  let cx = 0;
  let cy = 0;
  const rel = (x: number, y: number): string => {
    const X = Math.round(x), Y = Math.round(-y);
    const s = `${X - cx} ${Y - cy}`;
    cx = X;
    cy = Y;
    return s;
  };
  const quad = (c: { x: number; y: number }, x: number, y: number): string => {
    const ox = cx, oy = cy;
    const cX = Math.round(c.x) - ox, cY = Math.round(-c.y) - oy;
    return `q${cX} ${cY} ${rel(x, y)}`;
  };
  for (const { points } of contours) {
    const m = points.length;
    if (m === 0) continue;
    let startIdx = points.findIndex((p) => p.on);
    let start: { x: number; y: number };
    if (startIdx < 0) {
      const p0 = points[0]!, p1 = points[1 % m]!;
      start = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
      startIdx = 0;
    } else start = points[startIdx]!;
    parts.push(`m${rel(start.x, start.y)}`);
    let ctrl: { x: number; y: number } | null = null;
    for (let k = 1; k <= m; k++) {
      const p = points[(startIdx + k) % m]!;
      if (p.on) {
        if (ctrl) parts.push(quad(ctrl, p.x, p.y));
        else if (k < m) parts.push(`l${rel(p.x, p.y)}`);
        ctrl = null;
      } else {
        if (ctrl) parts.push(quad(ctrl, (ctrl.x + p.x) / 2, (ctrl.y + p.y) / 2));
        ctrl = p;
      }
    }
    if (ctrl) parts.push(quad(ctrl, start.x, start.y));
    parts.push('z');
    cx = Math.round(start.x);
    cy = Math.round(-start.y);
  }
  return parts.join('').replace(/ -/g, '-');
}
