// Snapshot tests of box trees: the gallery plus focused formulas, about 100 in all.
// Regenerate with UPDATE_SNAPSHOTS=1 npm test after an intended layout change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dumpBox } from '../src/box.ts';
import { GALLERY } from '../src/gallery.ts';
import { tree } from './helpers.ts';

const EXTRA = String.raw`x
x^2
x_2
x_i^2
\frac{1}{2}
\tfrac{1}{2}
\dfrac{a}{b}
a \over b
{n \choose k}
\sqrt{2}
\sqrt[n]{x}
\left( x \right)
\left[ \frac{a}{b} \right]
\left. \frac{dy}{dx} \right|_{x=0}
\bigl( x \bigr)
\sum_{i=1}^n
\int_0^1
\prod_{k}
\lim_{x \to 0}
\hat{x}
\vec{v}
\widehat{AB}
\overline{z}
\underline{w}
\overbrace{abc}
\underbrace{a+b}_{2}
\mathbb{N}
\mathcal{F}
\mathfrak{A}
\text{for all } x
\operatorname{tr} A
a + b - c
a = b
a, b; c
-a
a \cdot b \times c
f(x)
x'
x''
\alpha^\beta_\gamma
e^{-x^2/2}`.split('\n');

const formulas = [
  ...GALLERY.flatMap((g) => [`D ${g.tex}`]),
  ...EXTRA.map((t) => `D ${t}`),
  ...EXTRA.slice(0, 10).map((t) => `T ${t}`),
];

test(`box trees match the snapshot (${formulas.length} formulas)`, () => {
  const out = formulas.map((f) => {
    const display = f.startsWith('D ');
    const tex = f.slice(2);
    return `== ${display ? 'display' : 'text'}: ${tex}\n${dumpBox(tree(tex, display))}`;
  }).join('\n');
  const file = new URL('./snapshots/boxes.txt', import.meta.url);
  if (process.env.UPDATE_SNAPSHOTS || !existsSync(file)) {
    writeFileSync(file, out);
    return;
  }
  const want = readFileSync(file, 'utf8');
  if (out !== want) {
    const a = out.split('\n'), b = want.split('\n');
    const i = a.findIndex((l, j) => l !== b[j]);
    const header = a.slice(0, i + 1).reverse().find((l) => l.startsWith('== '));
    assert.fail(`box tree differs in "${header}" at line ${i + 1}:\n  got:  ${a[i]}\n  want: ${b[i]}`);
  }
});
