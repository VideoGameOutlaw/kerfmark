// Box tree produced by layout. All lengths are in em of the base font size.
// Inside an hlist a child's `shift` raises it (positive is up), as TeX's
// shift_amount does with the opposite sign. Inside a vlist every child has an
// explicit position: `x` from the left edge and `y` from the vlist baseline (up).

interface BoxBase {
  width: number;
  height: number;
  depth: number;
  /** what produced this box, for the inspector and the tests */
  role?: string;
}

export interface GlyphBox extends BoxBase { kind: 'glyph'; gid: number; scale: number; cp: number }
export interface KernBox extends BoxBase { kind: 'kern' }
export interface RuleBox extends BoxBase { kind: 'rule' }
export interface HListBox extends BoxBase {
  kind: 'hlist';
  children: Box[];
  shifts: number[];
  color?: string;
  /** phantoms keep their size but draw nothing */
  hidden?: boolean;
}
export interface VListBox extends BoxBase {
  kind: 'vlist';
  children: { box: Box; x: number; y: number }[];
}

export type Box = GlyphBox | KernBox | RuleBox | HListBox | VListBox;

export function kern(width: number, role?: string): KernBox {
  return role ? { kind: 'kern', width, height: 0, depth: 0, role } : { kind: 'kern', width, height: 0, depth: 0 };
}

export function rule(width: number, height: number, depth: number, role?: string): RuleBox {
  return role ? { kind: 'rule', width, height, depth, role } : { kind: 'rule', width, height, depth };
}

/** Packs boxes left to right; shifts[i] raises child i. */
export function hpack(children: Box[], role?: string, shifts?: number[]): HListBox {
  const sh = shifts ?? children.map(() => 0);
  let width = 0;
  let height = 0;
  let depth = 0;
  children.forEach((c, i) => {
    const s = sh[i] ?? 0;
    width += c.width;
    if (c.kind !== 'kern') {
      height = Math.max(height, c.height + s);
      depth = Math.max(depth, c.depth - s);
    }
  });
  const box: HListBox = { kind: 'hlist', children, shifts: sh, width, height, depth };
  if (role) box.role = role;
  return box;
}

/** Places boxes at explicit positions relative to a common baseline. */
export function vplace(children: { box: Box; x: number; y: number }[], role?: string, minWidth = 0): VListBox {
  let width = minWidth;
  let height = -Infinity;
  let depth = -Infinity;
  for (const { box, x, y } of children) {
    width = Math.max(width, x + box.width);
    height = Math.max(height, y + box.height);
    depth = Math.max(depth, box.depth - y);
  }
  if (children.length === 0) { height = 0; depth = 0; }
  const v: VListBox = { kind: 'vlist', children, width, height, depth };
  if (role) v.role = role;
  return v;
}

/** Compact, stable text dump of a box tree (used by the snapshot tests). */
export function dumpBox(box: Box, indent = ''): string {
  const f = (v: number) => {
    const r = Math.round(v * 10000) / 10000;
    return Object.is(r, -0) ? '0' : String(r);
  };
  const dims = `${f(box.width)}x${f(box.height)}+${f(box.depth)}`;
  const role = box.role ? ` ${box.role}` : '';
  switch (box.kind) {
    case 'glyph': return `${indent}glyph U+${box.cp.toString(16).toUpperCase().padStart(4, '0')}#${box.gid}@${f(box.scale)} ${dims}${role}\n`;
    case 'kern': return `${indent}kern ${f(box.width)}${role}\n`;
    case 'rule': return `${indent}rule ${dims}${role}\n`;
    case 'hlist': {
      let s = `${indent}hlist ${dims}${role}${box.hidden ? ' hidden' : ''}${box.color ? ` ${box.color}` : ''}\n`;
      box.children.forEach((c, i) => {
        const sh = box.shifts[i] ?? 0;
        s += dumpBox(c, indent + (sh ? `  ^${f(sh)} ` : '  '));
      });
      return s;
    }
    case 'vlist': {
      let s = `${indent}vlist ${dims}${role}\n`;
      for (const c of box.children) s += dumpBox(c.box, `${indent}  @${f(c.x)},${f(c.y)} `);
      return s;
    }
  }
}
