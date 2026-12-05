// Plants realistic layout bugs one at a time in a scratch copy of the project
// and checks that the unit tests (snapshots excluded) catch every one.
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

interface Bug { name: string; file: string; find: string; replace: string }

const BUGS: Bug[] = [
  {
    name: 'numerator of a text-style fraction stays in text style',
    file: 'src/layout/layout.ts',
    find: "const s: Style = ctx.style === 'D' ? 'T' : ctx.style === 'T' ? 'S' : 'SS';\n  return { ...ctx, style: s };\n}\nexport function denStyle",
    replace: "const s: Style = ctx.style === 'D' ? 'T' : ctx.style === 'T' ? 'T' : 'SS';\n  return { ...ctx, style: s };\n}\nexport function denStyle",
  },
  {
    name: 'superscript shift ignores cramped style',
    file: 'src/layout/layout.ts',
    find: "const shiftUp = ctx.cramped ? k(ctx, 'superscriptShiftUpCramped') : k(ctx, 'superscriptShiftUp');",
    replace: "const shiftUp = k(ctx, 'superscriptShiftUp');",
  },
  {
    name: 'missing medium space between Ord and Bin',
    file: 'src/layout/layout.ts',
    find: "'01BC000A', // ord",
    replace: "'010C000A', // ord",
  },
  {
    name: 'delimiter assembly counts one overlap too few',
    file: 'src/layout/stretch.ts',
    find: 'const longest = full - joints * minOverlap;',
    replace: 'const longest = full - (joints - 1) * minOverlap;',
  },
  {
    name: 'accent ignores the top accent attachment',
    file: 'src/layout/layout.ts',
    find: 'const baseAttach = inner && inner.gid !== null ? font.glyph(inner.gid).topAccent * s : base.width / 2;',
    replace: 'const baseAttach = base.width / 2;',
  },
  {
    name: 'radical uses the text-style gap in display style',
    file: 'src/layout/layout.ts',
    find: "isDisplay(ctx) ? 'radicalDisplayStyleVerticalGap' : 'radicalVerticalGap'",
    replace: "isDisplay(ctx) ? 'radicalVerticalGap' : 'radicalDisplayStyleVerticalGap'",
  },
  {
    name: 'a Bin after a Rel is not turned into an Ord',
    file: 'src/layout/layout.ts',
    find: "prev === 'bin' || prev === 'op' || prev === 'rel' ||",
    replace: "prev === 'bin' || prev === 'op' ||",
  },
];

const root = fileURLToPath(new URL('..', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'kerfmark-bugs-'));
let missed = 0;
try {
  for (const dir of ['src', 'test', 'scripts']) cpSync(join(root, dir), join(scratch, dir), { recursive: true });
  cpSync(join(root, 'package.json'), join(scratch, 'package.json'));
  symlinkSync(join(root, 'node_modules'), join(scratch, 'node_modules'));
  const tests = readdirSync(join(scratch, 'test')).filter((f) => f.endsWith('.test.ts') && f !== 'snapshot.test.ts').map((f) => join('test', f));
  const clean = spawnSync(process.execPath, ['--test', ...tests], { cwd: scratch, encoding: 'utf8' });
  if (clean.status !== 0) throw new Error('tests fail before any bug is planted');
  for (const bug of BUGS) {
    const path = join(scratch, bug.file);
    const original = readFileSync(path, 'utf8');
    const count = original.split(bug.find).length - 1;
    if (count !== 1) throw new Error(`"${bug.name}": anchor found ${count} times in ${bug.file}`);
    writeFileSync(path, original.replace(bug.find, bug.replace));
    const run = spawnSync(process.execPath, ['--test', ...tests], { cwd: scratch, encoding: 'utf8' });
    writeFileSync(path, original);
    const failed = [...run.stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
    if (run.status === 0) {
      missed++;
      console.log(`MISSED  ${bug.name}`);
    } else console.log(`caught  ${bug.name}\n        by: ${failed.join('; ')}`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
console.log(missed ? `${missed} planted bug(s) were not caught` : `all ${BUGS.length} planted bugs were caught`);
if (missed) process.exit(1);
