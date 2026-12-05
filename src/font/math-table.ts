// Parser for the OpenType MATH table: MathConstants, MathGlyphInfo
// (italics corrections, top accent attachment, extended shapes, math kerning)
// and MathVariants (size variants and glyph assemblies).

import { Reader, FontFormatError } from './sfnt.ts';

export const CONSTANT_NAMES = [
  'scriptPercentScaleDown', 'scriptScriptPercentScaleDown', 'delimitedSubFormulaMinHeight',
  'displayOperatorMinHeight', 'mathLeading', 'axisHeight', 'accentBaseHeight',
  'flattenedAccentBaseHeight', 'subscriptShiftDown', 'subscriptTopMax', 'subscriptBaselineDropMin',
  'superscriptShiftUp', 'superscriptShiftUpCramped', 'superscriptBottomMin',
  'superscriptBaselineDropMax', 'subSuperscriptGapMin', 'superscriptBottomMaxWithSubscript',
  'spaceAfterScript', 'upperLimitGapMin', 'upperLimitBaselineRiseMin', 'lowerLimitGapMin',
  'lowerLimitBaselineDropMin', 'stackTopShiftUp', 'stackTopDisplayStyleShiftUp',
  'stackBottomShiftDown', 'stackBottomDisplayStyleShiftDown', 'stackGapMin',
  'stackDisplayStyleGapMin', 'stretchStackTopShiftUp', 'stretchStackBottomShiftDown',
  'stretchStackGapAboveMin', 'stretchStackGapBelowMin', 'fractionNumeratorShiftUp',
  'fractionNumeratorDisplayStyleShiftUp', 'fractionDenominatorShiftDown',
  'fractionDenominatorDisplayStyleShiftDown', 'fractionNumeratorGapMin',
  'fractionNumDisplayStyleGapMin', 'fractionRuleThickness', 'fractionDenominatorGapMin',
  'fractionDenomDisplayStyleGapMin', 'skewedFractionHorizontalGap',
  'skewedFractionVerticalGap', 'overbarVerticalGap', 'overbarRuleThickness',
  'overbarExtraAscender', 'underbarVerticalGap', 'underbarRuleThickness',
  'underbarExtraDescender', 'radicalVerticalGap', 'radicalDisplayStyleVerticalGap',
  'radicalRuleThickness', 'radicalExtraAscender', 'radicalKernBeforeDegree',
  'radicalKernAfterDegree', 'radicalDegreeBottomRaisePercent',
] as const;

export type ConstantName = (typeof CONSTANT_NAMES)[number];
export type MathConstants = Record<ConstantName, number>;

/** Math kern: heights split the glyph into bands, kerns[i] applies below heights[i]. */
export interface MathKern { heights: number[]; kerns: number[] }
export interface KernInfo { topRight?: MathKern; topLeft?: MathKern; bottomRight?: MathKern; bottomLeft?: MathKern }

export interface GlyphPart {
  gid: number;
  startConnector: number;
  endConnector: number;
  fullAdvance: number;
  extender: boolean;
}

export interface Construction {
  variants: { gid: number; advance: number }[];
  /** parts listed bottom-to-top (vertical) or left-to-right (horizontal) */
  assembly?: { italic: number; parts: GlyphPart[] };
}

export interface MathTable {
  constants: MathConstants;
  italics: Map<number, number>;
  topAccent: Map<number, number>;
  extendedShapes: Set<number>;
  kerns: Map<number, KernInfo>;
  minConnectorOverlap: number;
  vertical: Map<number, Construction>;
  horizontal: Map<number, Construction>;
}

export function coverage(r: Reader): number[] {
  const format = r.u16();
  const out: number[] = [];
  if (format === 1) {
    const n = r.u16();
    for (let i = 0; i < n; i++) out.push(r.u16());
  } else if (format === 2) {
    const n = r.u16();
    for (let i = 0; i < n; i++) {
      const start = r.u16(), end = r.u16();
      r.u16();
      for (let g = start; g <= end; g++) out.push(g);
    }
  } else throw new FontFormatError(`unknown coverage format ${format}`);
  return out;
}

/** MathValueRecord: value + device-table offset (device tables ignored). */
function valueRecord(r: Reader): number {
  const v = r.i16();
  r.u16();
  return v;
}

function valueTable(r: Reader): Map<number, number> {
  const base = r.pos;
  const cov = coverage(r.at(base + r.u16()));
  const n = r.u16();
  const out = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const gid = cov[i];
    const v = valueRecord(r);
    if (gid !== undefined) out.set(gid, v);
  }
  return out;
}

function mathKern(r: Reader): MathKern {
  const n = r.u16();
  const heights: number[] = [];
  const kerns: number[] = [];
  for (let i = 0; i < n; i++) heights.push(valueRecord(r));
  for (let i = 0; i <= n; i++) kerns.push(valueRecord(r));
  return { heights, kerns };
}

function construction(r: Reader): Construction {
  const base = r.pos;
  const asmOff = r.u16();
  const n = r.u16();
  const variants = [];
  for (let i = 0; i < n; i++) variants.push({ gid: r.u16(), advance: r.u16() });
  const c: Construction = { variants };
  if (asmOff) {
    const a = r.at(base + asmOff);
    const italic = valueRecord(a);
    const count = a.u16();
    const parts: GlyphPart[] = [];
    for (let i = 0; i < count; i++) {
      const gid = a.u16(), startConnector = a.u16(), endConnector = a.u16(), fullAdvance = a.u16();
      const flags = a.u16();
      parts.push({ gid, startConnector, endConnector, fullAdvance, extender: (flags & 1) === 1 });
    }
    c.assembly = { italic, parts };
  }
  return c;
}

export function parseMathTable(view: DataView, offset: number): MathTable {
  const r = new Reader(view, offset);
  const version = r.u32();
  if (version !== 0x00010000) throw new FontFormatError(`unsupported MATH version 0x${version.toString(16)}`);
  const constOff = r.u16(), infoOff = r.u16(), variantsOff = r.u16();

  const c = r.at(offset + constOff);
  const constants = {} as MathConstants;
  CONSTANT_NAMES.forEach((name, i) => {
    if (i < 2) constants[name] = c.i16();
    else if (i < 4) constants[name] = c.u16();
    else if (name === 'radicalDegreeBottomRaisePercent') constants[name] = c.i16();
    else constants[name] = valueRecord(c);
  });

  const infoBase = offset + infoOff;
  const info = r.at(infoBase);
  const italicOff = info.u16(), accentOff = info.u16(), extOff = info.u16(), kernOff = info.u16();
  const italics = italicOff ? valueTable(r.at(infoBase + italicOff)) : new Map<number, number>();
  const topAccent = accentOff ? valueTable(r.at(infoBase + accentOff)) : new Map<number, number>();
  const extendedShapes = new Set(extOff ? coverage(r.at(infoBase + extOff)) : []);
  const kerns = new Map<number, KernInfo>();
  if (kernOff) {
    const kb = infoBase + kernOff;
    const k = r.at(kb);
    const cov = coverage(r.at(kb + k.u16()));
    const n = k.u16();
    for (let i = 0; i < n; i++) {
      const offs = [k.u16(), k.u16(), k.u16(), k.u16()];
      const ki: KernInfo = {};
      const keys = ['topRight', 'topLeft', 'bottomRight', 'bottomLeft'] as const;
      keys.forEach((key, j) => {
        const o = offs[j];
        if (o) ki[key] = mathKern(r.at(kb + o));
      });
      const gid = cov[i];
      if (gid !== undefined) kerns.set(gid, ki);
    }
  }

  const vb = offset + variantsOff;
  const v = r.at(vb);
  const minConnectorOverlap = v.u16();
  const vCovOff = v.u16(), hCovOff = v.u16(), vCount = v.u16(), hCount = v.u16();
  const vCov = vCovOff ? coverage(r.at(vb + vCovOff)) : [];
  const hCov = hCovOff ? coverage(r.at(vb + hCovOff)) : [];
  const vertical = new Map<number, Construction>();
  const horizontal = new Map<number, Construction>();
  const vOffs: number[] = [];
  for (let i = 0; i < vCount; i++) vOffs.push(v.u16());
  const hOffs: number[] = [];
  for (let i = 0; i < hCount; i++) hOffs.push(v.u16());
  vOffs.forEach((o, i) => { const g = vCov[i]; if (g !== undefined) vertical.set(g, construction(r.at(vb + o))); });
  hOffs.forEach((o, i) => { const g = hCov[i]; if (g !== undefined) horizontal.set(g, construction(r.at(vb + o))); });

  return { constants, italics, topAccent, extendedShapes, kerns, minConnectorOverlap, vertical, horizontal };
}
