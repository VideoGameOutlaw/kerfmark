// Serves web/dist, opens it in headless Chromium at 375 px and 1280 px,
// checks there is no sideways overflow and that the inspector reacts to hover.
//   node scripts/page-check.ts [--shots DIR]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../web/dist/', import.meta.url));
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent((req.url ?? '/').split(/[?#]/)[0]!)).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const addr = server.address();
const url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`;
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt >= 0 ? process.argv[shotsAt + 1] : undefined;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failed = false;
try {
  for (const width of [375, 800, 1024, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(url);
    // Types into the editor and waits until the rendered SVG is for that source.
    const typeTex = async (src: string): Promise<void> => {
      await page.getByRole('textbox', { name: 'LaTeX' }).fill(src);
      await page.waitForFunction((t) => document.querySelector('#out svg')?.getAttribute('aria-label') === t, src);
    };
    await typeTex('\\left( \\frac{a}{b} \\right) + \\sqrt[3]{x}');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) problems.push(`page overflows sideways by ${overflow}px`);
    const cards = await page.getByRole('button', { name: /^Load / }).count();
    if (cards < 60) problems.push(`gallery shows ${cards} cards`);
    const svg = page.locator('#insp svg');
    const box = await svg.boundingBox();
    if (!box) problems.push('no inspector SVG');
    else {
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
      const crumb = (await page.locator('#crumb').textContent()) ?? '';
      if (!/hlist|vlist|kern/.test(crumb)) problems.push(`hover shows no box path: "${crumb}"`);
    }
    // A formula wider than the editor must shrink to fit or scroll, never be cut off.
    const wide = '\\left( \\sum_{k=1}^n a_k b_k \\right)^2 \\leq \\left( \\sum_{k=1}^n a_k^2 \\right) \\left( \\sum_{k=1}^n b_k^2 \\right) + \\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx + \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}^{-1} = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}';
    await typeTex(wide);
    const clip = await page.evaluate(() => {
      const area = document.getElementById('out')!;
      const svg = area.querySelector('svg')!.getBoundingClientRect();
      const box = area.getBoundingClientRect();
      const fits = svg.left >= box.left - 0.5 && svg.right <= box.right + 0.5;
      const scrolls = getComputedStyle(area).overflowX === 'auto' && area.scrollWidth > area.clientWidth && area.classList.contains('scrolls');
      return fits || scrolls ? '' : `formula ${svg.width.toFixed(0)}px in a ${box.width.toFixed(0)}px area is clipped`;
    });
    if (clip) problems.push(clip);
    const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow2 > 0) problems.push(`page overflows sideways by ${overflow2}px with a wide formula`);
    await typeTex('x + \\oops');
    const err = (await page.locator('#errors').textContent()) ?? '';
    if (!err.includes('unknown command \\oops')) problems.push('error message not shown');
    await typeTex('\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}');
    if (box) await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    if (shots) await page.screenshot({ path: join(shots, `page-${width}.png`), fullPage: width === 375 });
    console.log(`${width}px: ${problems.length ? problems.join('; ') : 'ok'}`);
    if (problems.length) failed = true;
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) process.exit(1);
