// Reads one GSUB feature: the glyph alternates a feature such as `ssty`
// (script-style forms) maps each glyph to. Single (type 1) and alternate
// (type 3) substitutions are read, also behind extension (type 7) lookups.
import { Reader, FontFormatError } from './sfnt.ts';
import { coverage } from './math-table.ts';

/** glyph id -> alternates in order (for ssty: [script form, scriptscript form]) */
export type Alternates = Map<number, number[]>;

export function parseGsubFeature(view: DataView, gsubOffset: number, featureTag: string): Alternates {
  const head = new Reader(view, gsubOffset);
  const major = head.u16();
  head.u16();
  if (major !== 1) throw new FontFormatError(`unsupported GSUB version ${major}`);
  head.u16(); // script list: every script/language system of a math font uses the same ssty lookups
  const featureList = gsubOffset + head.u16();
  const lookupList = gsubOffset + head.u16();

  const lookups = new Set<number>();
  const fl = new Reader(view, featureList);
  const nFeatures = fl.u16();
  for (let i = 0; i < nFeatures; i++) {
    const tag = fl.tag();
    const off = fl.u16();
    if (tag !== featureTag) continue;
    const f = new Reader(view, featureList + off);
    f.u16();
    const n = f.u16();
    for (let j = 0; j < n; j++) lookups.add(f.u16());
  }

  const out: Alternates = new Map();
  const ll = new Reader(view, lookupList);
  const nLookups = ll.u16();
  const lookupOffsets: number[] = [];
  for (let i = 0; i < nLookups; i++) lookupOffsets.push(lookupList + ll.u16());
  for (const index of [...lookups].sort((a, b) => a - b)) {
    const at = lookupOffsets[index];
    if (at === undefined) throw new FontFormatError(`GSUB lookup ${index} out of range`);
    const l = new Reader(view, at);
    const type = l.u16();
    l.u16();
    const n = l.u16();
    for (let s = 0; s < n; s++) {
      let sub = at + l.u16();
      let t = type;
      if (t === 7) {
        const e = new Reader(view, sub);
        e.u16();
        t = e.u16();
        sub += e.u32();
      }
      readSubtable(view, sub, t, out);
    }
  }
  return out;
}

function readSubtable(view: DataView, at: number, type: number, out: Alternates): void {
  const r = new Reader(view, at);
  const format = r.u16();
  const cov = coverage(new Reader(view, at + r.u16()));
  const put = (gid: number, alts: number[]): void => { if (!out.has(gid) && alts.length) out.set(gid, alts); };
  if (type === 1 && format === 1) {
    const delta = r.i16();
    for (const g of cov) put(g, [(g + delta) & 0xffff]);
  } else if (type === 1 && format === 2) {
    const n = r.u16();
    for (let i = 0; i < n; i++) { const g = cov[i]; const s = r.u16(); if (g !== undefined) put(g, [s]); }
  } else if (type === 3 && format === 1) {
    const n = r.u16();
    for (let i = 0; i < n; i++) {
      const set = new Reader(view, at + r.u16());
      const m = set.u16();
      const alts: number[] = [];
      for (let j = 0; j < m; j++) alts.push(set.u16());
      const g = cov[i];
      if (g !== undefined) put(g, alts);
    }
  }
  // Other lookup types (ligatures, contextual) are not used by ssty in math fonts.
}
