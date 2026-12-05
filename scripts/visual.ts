// Visual regression: renders the gallery to PNG in headless Chromium and
// compares each image with the committed golden.
//   node scripts/visual.ts            compare (exit 1 on any failure)
//   node scripts/visual.ts --update   rewrite the goldens
//   node scripts/visual.ts --sheet F  also save a contact sheet PNG to F
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { render } from '../src/index.ts';
import { stixTwoMath } from '../src/font/stix.ts';
import { GALLERY } from '../src/gallery.ts';
import { decodePng, diffFraction } from './png.ts';

/** A pixel differs when a channel moves by more than this (0-255). */
export const CHANNEL_THRESHOLD = 64;
/** A formula fails when more than this fraction of its pixels differ. */
export const MAX_DIFF_FRACTION = 0.005;

const goldenDir = fileURLToPath(new URL('../test/golden/', import.meta.url));
const args = process.argv.slice(2);
const update = args.includes('--update');
const sheetAt = args.indexOf('--sheet');
const sheet = sheetAt >= 0 ? args[sheetAt + 1] : undefined;

const font = stixTwoMath();
const svgs = GALLERY.map((g, i) => render(g.tex, font, { fontSize: 28, idPrefix: `g${i}_`, padding: 0.15 }).svg);
const page_ = (body: string) => `<!doctype html><html><head><style>
body{margin:0;background:#fff;color:#000}
.f{display:inline-block;margin:4px;vertical-align:top;line-height:0}
</style></head><body>${body}</body></html>`;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--force-device-scale-factor=1'] });
let failures = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  mkdirSync(goldenDir, { recursive: true });
  for (let i = 0; i < GALLERY.length; i++) {
    const name = GALLERY[i]!.name;
    // one formula per page so every image starts on a whole pixel
    await page.setContent(page_(`<div class="f" id="f${i}">${svgs[i]}</div>`));
    const png = await page.locator(`#f${i}`).screenshot();
    const file = `${goldenDir}${name}.png`;
    if (update || !existsSync(file)) {
      writeFileSync(file, png);
      continue;
    }
    const frac = diffFraction(decodePng(png), decodePng(readFileSync(file)), CHANNEL_THRESHOLD);
    if (frac > MAX_DIFF_FRACTION) {
      failures++;
      writeFileSync(`${goldenDir}${name}.actual.png`, png);
      console.log(`FAIL ${name}: ${(frac * 100).toFixed(2)}% of pixels differ`);
    }
  }
  if (sheet) {
    await page.setContent(page_(svgs.map((s) => `<div class="f">${s}</div>`).join('')));
    await page.screenshot({ path: sheet, fullPage: true });
  }
} finally {
  await browser.close();
}
if (update) console.log(`wrote ${GALLERY.length} goldens`);
else console.log(`${GALLERY.length - failures}/${GALLERY.length} formulas match their goldens (tolerance: ${MAX_DIFF_FRACTION * 100}% of pixels beyond ${CHANNEL_THRESHOLD}/255)`);
if (failures) process.exit(1);
