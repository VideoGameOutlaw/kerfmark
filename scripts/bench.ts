// Measures parse + layout + SVG time per gallery formula.
import { render } from '../src/index.ts';
import { stixTwoMath } from '../src/font/stix.ts';
import { GALLERY } from '../src/gallery.ts';

const font = stixTwoMath();
const ROUNDS = Number(process.argv[2] ?? 200);
for (const g of GALLERY) render(g.tex, font); // warm up the JIT and the glyph cache

const times: number[] = [];
let bytes = 0;
const t0 = performance.now();
for (let r = 0; r < ROUNDS; r++) {
  for (const g of GALLERY) {
    const s = performance.now();
    bytes += render(g.tex, font).svg.length;
    times.push(performance.now() - s);
  }
}
const total = performance.now() - t0;
times.sort((a, b) => a - b);
const q = (p: number) => times[Math.min(times.length - 1, Math.floor(p * times.length))]!;
console.log(`${GALLERY.length} formulas x ${ROUNDS} rounds on Node ${process.version}`);
console.log(`mean ${(total / times.length * 1000).toFixed(1)} us, median ${(q(0.5) * 1000).toFixed(1)} us, p95 ${(q(0.95) * 1000).toFixed(1)} us, max ${(q(1) * 1000).toFixed(1)} us per formula`);
console.log(`mean SVG size ${(bytes / times.length / 1024).toFixed(1)} KiB`);
