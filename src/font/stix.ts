// The bundled STIX Two Math subset (SIL Open Font License 1.1, see fonts/OFL-STIXTwoMath.txt).
import data from './stix-two-math.json' with { type: 'json' };
import { MathFont, type FontData } from './data.ts';

let cached: MathFont | null = null;

export function stixTwoMath(): MathFont {
  cached ??= new MathFont(data as unknown as FontData);
  return cached;
}
