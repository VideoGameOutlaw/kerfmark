// Extracts the compact glyph and metrics file the engine runs on from the full
// STIX Two Math font. Run with: npm run font
//
// Provenance: the STIX Fonts project publishes STIX Two Math only as a GitHub
// release (stipub/stixfonts), not on a package registry. The devDependency
// @reductoai/portable-fonts 0.0.5 carries the unmodified STIXTwoMath-Regular.ttf
// of release 2.13 (name table: STIX Fonts Project, Tiro Typeworks, OFL 1.1).
// The other npm copies were checked and are not the same file: the Google Fonts
// build in @expo-google-fonts/stix-two-math is re-hinted and has a different
// hash, and @fontsource ships WOFF2 subsets. The SHA-256 below pins the exact
// bytes, so a changed upstream file stops the build instead of slipping in.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSfnt, contoursToPath } from '../src/font/sfnt.ts';
import { parseMathTable } from '../src/font/math-table.ts';
import { parseGsubFeature } from '../src/font/gsub.ts';
import type { FontData, GlyphRecord } from '../src/font/data.ts';

export const FONT_PATH = fileURLToPath(
  new URL('../node_modules/@reductoai/portable-fonts/files/STIXTwoMath-Regular.ttf', import.meta.url),
);
export const FONT_SHA256 = '49b22767985171bce579307b21d98f4d35012fa39e316acc4ffcab8644dfb69b';

/** Reads the font file and refuses any bytes other than STIX Two Math 2.13. */
export function readFont(): Uint8Array {
  const bytes = readFileSync(FONT_PATH);
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== FONT_SHA256) throw new Error(`${FONT_PATH} has SHA-256 ${hash}, expected ${FONT_SHA256} (STIX Two Math 2.13)`);
  return bytes;
}
const OUT = fileURLToPath(new URL('../src/font/stix-two-math.json', import.meta.url));

/** Code point ranges the engine can reach from LaTeX input. */
const RANGES: [number, number][] = [
  [0x20, 0x7e], [0xa0, 0xff], [0x131, 0x131], [0x237, 0x237], [0x2c6, 0x2dc], [0x300, 0x30c],
  [0x338, 0x338], [0x391, 0x3a9], [0x3b1, 0x3c9], [0x3d1, 0x3d6], [0x3f0, 0x3f5],
  [0x2016, 0x2016], [0x2020, 0x2026], [0x2032, 0x2037], [0x2057, 0x2057], [0x20d6, 0x20e1],
  [0x2100, 0x214f], [0x2190, 0x21ff], [0x2200, 0x22ff], [0x2308, 0x230b], [0x2322, 0x2323],
  [0x2329, 0x232a], [0x23b4, 0x23b5], [0x23dc, 0x23e1], [0x25a1, 0x25a1], [0x25b3, 0x25b3],
  [0x25bd, 0x25bd], [0x25cb, 0x25cb], [0x2605, 0x2605], [0x27e6, 0x27ef], [0x27f5, 0x27fc],
  [0x2a00, 0x2a1c], [0x2a3f, 0x2a3f], [0x2a7d, 0x2a7e], [0x2aaf, 0x2ab0], [0x1d400, 0x1d4cf], [0x1d504, 0x1d56b],
  [0x1d5a0, 0x1d5d3], [0x1d670, 0x1d6a3], [0x1d6a8, 0x1d755], [0x1d7ce, 0x1d7d7], [0x1d7d8, 0x1d7e1], [0x1d7f6, 0x1d7ff],
];

export function extract(bytes: Uint8Array): FontData {
  const font = parseSfnt(bytes);
  const mathRec = font.tables.get('MATH');
  if (!mathRec) throw new Error('font has no MATH table');
  const math = parseMathTable(font.view, mathRec.offset);

  const cmap: [number, number][] = [];
  const want = new Set<number>();
  for (const [lo, hi] of RANGES) {
    for (let cp = lo; cp <= hi; cp++) {
      const gid = font.cmap.get(cp);
      if (gid === undefined) continue;
      cmap.push([cp, gid]);
      want.add(gid);
    }
  }
  // Pull in every size variant and assembly part reachable from those glyphs.
  const reach = (table: typeof math.vertical) => {
    for (const gid of [...want]) {
      const c = table.get(gid);
      if (!c) continue;
      for (const v of c.variants) want.add(v.gid);
      for (const p of c.assembly?.parts ?? []) want.add(p.gid);
    }
  };
  // Script-size forms (GSUB ssty) of every character glyph: [script, scriptscript].
  const gsub = font.tables.get('GSUB');
  const sstyAll = gsub ? parseGsubFeature(font.view, gsub.offset, 'ssty') : new Map<number, number[]>();
  const ssty: Record<number, number[]> = {};
  // Plain math italic letters, digits, Greek, operators and primes get their
  // forms; the bold, script, fraktur, sans and monospace alphabets do not, as
  // they would almost double the file for rarely scripted letters.
  const sstyFor = new Set<number>();
  for (const [cp, gid] of cmap) {
    if (cp < 0x1d400 || (cp >= 0x1d434 && cp <= 0x1d467) || (cp >= 0x1d6e2 && cp <= 0x1d71b)) sstyFor.add(gid);
  }
  for (const gid of [...want]) {
    if (!sstyFor.has(gid)) continue;
    const alts = sstyAll.get(gid);
    if (!alts) continue;
    ssty[gid] = alts.slice(0, 1);
    for (const a of ssty[gid]!) want.add(a);
  }
  reach(math.vertical);
  reach(math.horizontal);
  // Variants may themselves own constructions (rare); one more pass is enough for STIX.
  reach(math.vertical);
  reach(math.horizontal);

  const glyphs: Record<number, GlyphRecord> = {};
  for (const gid of [...want].sort((a, b) => a - b)) {
    const bb = font.bbox(gid);
    glyphs[gid] = [
      font.advance(gid),
      bb ? bb.xMin : 0, bb ? bb.yMin : 0, bb ? bb.xMax : 0, bb ? bb.yMax : 0,
      math.italics.get(gid) ?? 0,
      math.topAccent.get(gid) ?? null,
      contoursToPath(font.contours(gid)),
    ];
  }
  const pick = <T>(m: Map<number, T>) => {
    const o: Record<number, T> = {};
    for (const [k, v] of m) if (want.has(k)) o[k] = v;
    return o;
  };
  return {
    name: 'STIX Two Math',
    unitsPerEm: font.unitsPerEm,
    constants: math.constants,
    minConnectorOverlap: math.minConnectorOverlap,
    cmap,
    glyphs,
    extended: [...math.extendedShapes].filter((g) => want.has(g)),
    kerns: pick(math.kerns),
    vertical: pick(math.vertical),
    horizontal: pick(math.horizontal),
    ssty,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const data = extract(readFont());
  const json = JSON.stringify(data);
  writeFileSync(OUT, json + '\n');
  console.log(`wrote ${Object.keys(data.glyphs).length} glyphs, ${(json.length / 1024).toFixed(0)} KiB`);
}
