// Matrices, arrays, cases and aligned: columns are aligned l/c/r, rows get
// LaTeX's array strut (0.7 and 0.3 of a 1.2 em baseline skip), and the whole
// block is centred on the math axis between optional stretchy delimiters.
import { hpack, kern, vplace, type Box, type HListBox } from '../box.ts';
import type { Node, Style } from '../parser.ts';
import {
  axisCentered, delimiterSize, k, layoutList, scaleOf, NULL_DELIMITER_SPACE, type Ctx,
} from './layout.ts';
import { verticalGlyph } from './stretch.ts';

const STRUT_HEIGHT = 0.84;
const STRUT_DEPTH = 0.36;

export function layoutArray(n: Extract<Node, { type: 'array' }>, ctx: Ctx): HListBox {
  const aligned = n.env === 'aligned' || n.env.startsWith('align') || n.env === 'gathered';
  const small = n.env === 'smallmatrix';
  const cellStyle: Style = aligned ? 'D' : small ? 'S' : ctx.style === 'D' ? 'T' : ctx.style;
  const cellCtx: Ctx = { ...ctx, style: cellStyle, cramped: false };
  const cols = Math.max(0, ...n.rows.map((r) => r.length));
  const cells: HListBox[][] = n.rows.map((row) => row.map((cell, j) => {
    // In align environments the right-hand column starts with an empty Ord so
    // that a leading relation gets its spacing, as amsmath does with {}.
    const body: Node[] = aligned && j % 2 === 1 && cell.length > 0
      ? [{ type: 'group', cls: 'ord', body: [], span: cell[0]!.span }, ...cell]
      : cell;
    return layoutList(body, cellCtx, 'cell');
  }));
  const s = scaleOf(ctx);
  const widths: number[] = [];
  for (let j = 0; j < cols; j++) widths.push(Math.max(0, ...cells.map((r) => r[j]?.width ?? 0)));
  const align = (j: number): string => {
    if (n.align.length) return n.align[aligned ? j % 2 : Math.min(j, n.align.length - 1)] ?? 'c';
    return 'c';
  };
  const colSep = (j: number): number => {
    if (aligned) return j % 2 === 1 ? 2 : 0;
    if (n.env === 'cases') return 1;
    return small ? 0.5 * s : 1;
  };
  const strutH = (small ? 0.7 : 1) * STRUT_HEIGHT * s;
  const strutD = (small ? 0.7 : 1) * STRUT_DEPTH * s;
  const jot = aligned ? 0.3 : 0;
  const rows: { box: Box; x: number; y: number }[] = [];
  let y = 0;
  cells.forEach((row, i) => {
    const h = Math.max(strutH, ...row.map((c) => c.height));
    const d = Math.max(strutD, ...row.map((c) => c.depth));
    if (i > 0) y -= h + jot;
    const kids: Box[] = [];
    for (let j = 0; j < cols; j++) {
      const cell = row[j] ?? hpack([], 'cell');
      const w = widths[j] ?? 0;
      const a = align(j);
      const left = a === 'l' ? 0 : a === 'r' ? w - cell.width : (w - cell.width) / 2;
      if (j > 0) kids.push(kern(colSep(j - 1), 'column-sep'));
      kids.push(kern(left, 'cell-pad'), cell, kern(w - cell.width - left, 'cell-pad'));
    }
    const line = hpack(kids, 'row');
    line.height = Math.max(line.height, h);
    line.depth = Math.max(line.depth, d);
    rows.push({ box: line, x: 0, y });
    y -= d;
  });
  const table = vplace(rows, 'array');
  // centre the table on the axis
  const shift = k(ctx, 'axisHeight') - (table.height - table.depth) / 2;
  const centred = hpack([table], 'array-body', [shift]);
  if (!n.left && !n.right) return hpack([centred], n.env);
  const size = delimiterSize(centred.height, centred.depth, ctx);
  const side = (cp: number): Box => cp
    ? axisCentered(verticalGlyph(ctx.font, cp, size, s).box, ctx)
    : kern(NULL_DELIMITER_SPACE * s, 'nulldelimiter');
  const pad = n.env === 'cases' ? 0.17 * s : 0;
  return hpack([side(n.left), kern(pad), centred, kern(pad), side(n.right)], n.env);
}
