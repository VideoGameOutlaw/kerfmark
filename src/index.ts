// Public API: parse LaTeX math, lay it out with the MATH table, render SVG.
import type { Box } from './box.ts';
import { MathFont, type FontData } from './font/data.ts';
import { layoutList } from './layout/layout.ts';
import { parse, type Node, type ParseError } from './parser.ts';
import { toMathML } from './render/mathml.ts';
import { renderSvg, type SvgOptions } from './render/svg.ts';

export { MathFont, parse, renderSvg, toMathML, layoutList };
export type { Box, FontData, Node, ParseError, SvgOptions };
export { dumpBox } from './box.ts';
export { placeBoxes, type PlacedBox } from './render/svg.ts';

export interface RenderOptions extends SvgOptions {
  /** display style (D) instead of text style (T); default true */
  display?: boolean;
  /** also produce MathML */
  mathml?: boolean;
}

export interface RenderResult {
  svg: string;
  width: number;
  height: number;
  baseline: number;
  /** box dimensions in em */
  box: { width: number; height: number; depth: number };
  tree: Box;
  errors: ParseError[];
  mathml?: string;
}

export function layout(src: string, font: MathFont, display = true): { tree: Box; nodes: Node[]; errors: ParseError[] } {
  const { nodes, errors } = parse(src);
  const tree = layoutList(nodes, { font, style: display ? 'D' : 'T', cramped: false }, 'formula');
  return { tree, nodes, errors };
}

export function render(src: string, font: MathFont, opts: RenderOptions = {}): RenderResult {
  const display = opts.display ?? true;
  const { tree, nodes, errors } = layout(src, font, display);
  const out = renderSvg(tree, font, { ariaLabel: src, ...opts });
  const result: RenderResult = {
    ...out,
    box: { width: tree.width, height: tree.height, depth: tree.depth },
    tree,
    errors,
  };
  if (opts.mathml) result.mathml = toMathML(nodes, display);
  return result;
}
