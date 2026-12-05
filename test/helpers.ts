import type { Box } from '../src/box.ts';
import { stixTwoMath } from '../src/font/stix.ts';
import { layout } from '../src/index.ts';

export const font = stixTwoMath();
export const c = font.c;
export const EPS = 1e-9;

export function tree(src: string, display = true): Box {
  return layout(src, font, display).tree;
}

/** Every box in the tree with its absolute baseline offset (up) and x. */
export function walk(root: Box): { box: Box; x: number; y: number }[] {
  const out: { box: Box; x: number; y: number }[] = [];
  const go = (b: Box, x: number, y: number): void => {
    out.push({ box: b, x, y });
    if (b.kind === 'hlist') {
      let cx = x;
      b.children.forEach((ch, i) => { go(ch, cx, y + (b.shifts[i] ?? 0)); cx += ch.width; });
    } else if (b.kind === 'vlist') for (const ch of b.children) go(ch.box, x + ch.x, y + ch.y);
  };
  go(root, 0, 0);
  return out;
}

export function find(root: Box, role: string): { box: Box; x: number; y: number } {
  const hit = walk(root).find((e) => e.box.role === role);
  if (!hit) throw new Error(`no box with role ${role}`);
  return hit;
}

export function findAll(root: Box, role: string): { box: Box; x: number; y: number }[] {
  return walk(root).filter((e) => e.box.role === role);
}

export function glyphs(root: Box): { cp: number; scale: number; x: number; y: number; gid: number }[] {
  return walk(root).flatMap((e) => e.box.kind === 'glyph' ? [{ cp: e.box.cp, scale: e.box.scale, x: e.x, y: e.y, gid: e.box.gid }] : []);
}
