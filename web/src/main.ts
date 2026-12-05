import { render, placeBoxes, type PlacedBox } from '../../src/index.ts';
import { stixTwoMath } from '../../src/font/stix.ts';
import { GALLERY } from '../../src/gallery.ts';

const font = stixTwoMath();
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const tex = $<HTMLTextAreaElement>('tex');
const displayBox = $<HTMLInputElement>('display');
const showMl = $<HTMLInputElement>('showml');
const out = $('out');
const insp = $('insp');
const errors = $('errors');
const metrics = $('metrics');
const timing = $('timing');
const mathml = $('mathml');
const crumb = $('crumb');
const treeList = $('tree');

const COLORS: Record<string, string> = { hlist: '#1565c0', vlist: '#2e7d32', kern: '#c2185b' };
let placed: PlacedBox[] = [];

const params = new URLSearchParams(location.hash.slice(1));
tex.value = params.get('tex') ?? GALLERY[0]!.tex;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function update(): void {
  const src = tex.value;
  const t0 = performance.now();
  const r = render(src, font, { display: displayBox.checked, fontSize: 30, idPrefix: 'ed', mathml: showMl.checked });
  const ms = performance.now() - t0;
  out.innerHTML = r.svg;
  fit(out);
  timing.textContent = `layout + SVG ${ms.toFixed(2)} ms`;
  metrics.textContent = `width ${r.box.width.toFixed(3)} em, height ${r.box.height.toFixed(3)} em, depth ${r.box.depth.toFixed(3)} em, baseline ${r.baseline.toFixed(1)} px from the top`;
  errors.innerHTML = r.errors.map((e) =>
    `<li>${esc(e.message)} at ${e.span.start}–${e.span.end}: <code>${esc(src.slice(e.span.start, e.span.end) || ' ')}</code></li>`).join('');
  mathml.hidden = !showMl.checked;
  mathml.textContent = r.mathml ?? '';
  renderInspector(src);
}

/** Narrowest scale a wide formula is shrunk to before the area scrolls instead. */
const MIN_FIT = 0.6;

/**
 * Shrinks a formula wider than its area (down to MIN_FIT of its size); past
 * that the area scrolls sideways with a visible scrollbar, so nothing is clipped.
 */
function fit(area: HTMLElement): void {
  const svg = area.querySelector('svg');
  if (!svg) return;
  const w = Number(svg.getAttribute('width'));
  const h = Number(svg.getAttribute('height'));
  const cs = getComputedStyle(area);
  const avail = area.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const scale = w > avail && avail > 0 ? Math.max(avail / w, MIN_FIT) : 1;
  svg.style.width = `${w * scale}px`;
  svg.style.height = `${h * scale}px`;
  area.classList.toggle('scrolls', w * scale > avail + 0.5);
}

new ResizeObserver(() => fit(out)).observe(out);

function renderInspector(src: string): void {
  const r = render(src, font, { display: displayBox.checked, fontSize: 40, idPrefix: 'in', inspect: true });
  insp.innerHTML = r.svg;
  insp.classList.toggle('scrolls', r.width > insp.clientWidth);
  const svg = insp.querySelector('svg');
  if (!svg) return;
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  g.setAttribute('class', 'hl');
  g.setAttribute('visibility', 'hidden');
  svg.appendChild(g);
  placed = placeBoxes(r.tree);
  treeList.innerHTML = '';
  const depth = new Map<number, number>();
  for (const b of placed) {
    const d = b.parent < 0 ? 0 : (depth.get(b.parent) ?? 0) + 1;
    depth.set(b.id, d);
    if (b.kind === 'glyph' || b.kind === 'rule') continue;
    const li = document.createElement('li');
    li.textContent = `${'  '.repeat(d)}${b.kind} ${b.role} ${b.width.toFixed(3)}×${(b.height + b.depth).toFixed(3)}`;
    li.dataset.id = String(b.id);
    treeList.appendChild(li);
  }
  svg.addEventListener('mousemove', (ev) => {
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const m = svg.getScreenCTM();
    if (!m) return;
    const p = pt.matrixTransform(m.inverse());
    // innermost list or kern under the pointer
    let hit: PlacedBox | null = null;
    for (const b of placed) {
      if (b.kind === 'glyph' || b.kind === 'rule') continue;
      const w = Math.max(Math.abs(b.width), 0.02);
      const x0 = Math.min(b.x, b.x + b.width);
      const top = b.kind === 'kern' ? -0.1 : b.y;
      const bottom = b.kind === 'kern' ? 0.1 : b.y + b.height + b.depth;
      if (p.x >= x0 && p.x <= x0 + w && p.y >= top && p.y <= bottom) hit = b;
    }
    highlight(hit);
  });
  svg.addEventListener('mouseleave', () => highlight(null));
}

function highlight(b: PlacedBox | null): void {
  const rect = insp.querySelector<SVGRectElement>('rect.hl');
  for (const li of treeList.querySelectorAll('li.on')) li.classList.remove('on');
  if (!rect) return;
  if (!b) {
    rect.setAttribute('visibility', 'hidden');
    crumb.innerHTML = '&nbsp;';
    return;
  }
  const kern = b.kind === 'kern';
  rect.setAttribute('x', String(Math.min(b.x, b.x + b.width)));
  rect.setAttribute('y', String(kern ? b.y - 0.15 : b.y));
  rect.setAttribute('width', String(Math.max(Math.abs(b.width), 0.01)));
  rect.setAttribute('height', String(kern ? 0.3 : Math.max(b.height + b.depth, 0.01)));
  rect.setAttribute('stroke', COLORS[b.kind] ?? '#000');
  rect.setAttribute('visibility', 'visible');
  const chain: string[] = [];
  for (let c: PlacedBox | undefined = b; c; c = placed[c.parent]) chain.unshift(`${c.kind} ${c.role}`);
  crumb.textContent = `${chain.join(' › ')}  (${b.width.toFixed(3)} × ${b.height.toFixed(3)} + ${b.depth.toFixed(3)} em)`;
  treeList.querySelector(`li[data-id="${b.id}"]`)?.classList.add('on');
}

treeList.addEventListener('mouseover', (ev) => {
  const id = (ev.target as HTMLElement).dataset.id;
  if (id !== undefined) highlight(placed[Number(id)] ?? null);
});
treeList.addEventListener('mouseleave', () => highlight(null));

let pending = 0;
tex.addEventListener('input', () => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => {
    update();
    history.replaceState(null, '', `#tex=${encodeURIComponent(tex.value)}`);
  });
});
displayBox.addEventListener('change', update);
showMl.addEventListener('change', update);

const gallery = $('gallery');
GALLERY.forEach((g, i) => {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'card';
  card.setAttribute('aria-label', `Load ${g.name.replace(/-/g, ' ')}`);
  const r = render(g.tex, font, { fontSize: 20, idPrefix: `ga${i}_` });
  card.innerHTML = `${r.svg}<span>${esc(g.name.replace(/-/g, ' '))}</span>`;
  card.addEventListener('click', () => {
    tex.value = g.tex;
    update();
    tex.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  gallery.appendChild(card);
});

update();
