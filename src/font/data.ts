// The compact font file format and the runtime view the layout engine uses.
import type { Construction, KernInfo, MathConstants, MathKern } from './math-table.ts';

/** [advance, xMin, yMin, xMax, yMax, italic, topAccent | null, svg path (y down, font units)] */
export type GlyphRecord = [number, number, number, number, number, number, number | null, string];

export interface FontData {
  name: string;
  unitsPerEm: number;
  constants: MathConstants;
  minConnectorOverlap: number;
  cmap: [number, number][];
  glyphs: Record<number, GlyphRecord>;
  extended: number[];
  kerns: Record<number, KernInfo>;
  vertical: Record<number, Construction>;
  horizontal: Record<number, Construction>;
  /** GSUB ssty alternates: glyph -> [script style form, scriptscript style form] */
  ssty: Record<number, number[]>;
}

export interface GlyphMetrics {
  gid: number;
  /** all lengths in em */
  advance: number;
  height: number;
  depth: number;
  xMin: number;
  xMax: number;
  /** raw vertical extent of the outline (may be above or below the baseline) */
  yMin: number;
  yMax: number;
  italic: number;
  /** horizontal position of the top accent attachment, defaults to half the advance */
  topAccent: number;
  hasTopAccent: boolean;
  path: string;
}

export class MathFont {
  readonly data: FontData;
  readonly em: number;
  /** MathConstants converted to em (percentages are left as-is) */
  readonly c: MathConstants;
  readonly minConnectorOverlap: number;
  private readonly cmap = new Map<number, number>();
  private readonly cache = new Map<number, GlyphMetrics>();
  private readonly extended: Set<number>;

  constructor(data: FontData) {
    this.data = data;
    this.em = data.unitsPerEm;
    for (const [cp, gid] of data.cmap) this.cmap.set(cp, gid);
    const c = { ...data.constants };
    for (const k of Object.keys(c) as (keyof MathConstants)[]) {
      if (k !== 'scriptPercentScaleDown' && k !== 'scriptScriptPercentScaleDown' && k !== 'radicalDegreeBottomRaisePercent') {
        c[k] = c[k] / this.em;
      }
    }
    this.c = c;
    this.minConnectorOverlap = data.minConnectorOverlap / this.em;
    this.extended = new Set(data.extended);
  }

  glyphId(cp: number): number | undefined { return this.cmap.get(cp); }

  glyph(gid: number): GlyphMetrics {
    const hit = this.cache.get(gid);
    if (hit) return hit;
    const g = this.data.glyphs[gid];
    if (!g) throw new Error(`glyph ${gid} is not in the extracted font data`);
    const e = this.em;
    const m: GlyphMetrics = {
      gid,
      advance: g[0] / e,
      xMin: g[1] / e,
      depth: Math.max(0, -g[2] / e),
      xMax: g[3] / e,
      height: Math.max(0, g[4] / e),
      yMin: g[2] / e,
      yMax: g[4] / e,
      italic: g[5] / e,
      topAccent: g[6] === null ? g[0] / e / 2 : g[6] / e,
      hasTopAccent: g[6] !== null,
      path: g[7],
    };
    this.cache.set(gid, m);
    return m;
  }

  /** The glyph to draw in script (level 1) or scriptscript (level 2) style: the font's ssty form if it has one. */
  scriptForm(gid: number, level: 0 | 1 | 2): number {
    if (level === 0) return gid;
    const alts = this.data.ssty[gid];
    if (!alts) return gid;
    return alts[level - 1] ?? alts[0] ?? gid;
  }

  isExtended(gid: number): boolean { return this.extended.has(gid); }

  construction(gid: number, vertical: boolean): Construction | undefined {
    return (vertical ? this.data.vertical : this.data.horizontal)[gid];
  }

  /** Math kern value (em) at a given height (em) for one corner, or 0. */
  kern(gid: number, corner: keyof KernInfo, height: number): number {
    const k: MathKern | undefined = this.data.kerns[gid]?.[corner];
    if (!k) return 0;
    const h = height * this.em;
    let i = 0;
    while (i < k.heights.length && h >= (k.heights[i] ?? 0)) i++;
    return (k.kerns[i] ?? 0) / this.em;
  }
}
