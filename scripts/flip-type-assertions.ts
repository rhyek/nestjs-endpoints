// Flips each type assertion in the given files, one at a time (`.toX` ⇄ `.not.toX`), and runs the
// type check of the project each file is in. A flipped assertion must fail it: one that passes
// both ways asserts nothing. Each file is restored after every flip, and when the script stops.
//
// By default only the assertions on lines changed since HEAD are flipped (all of them in a file git
// doesn't track yet); `--all` flips every one. It exits with 1 when an assertion passes flipped.
//
//   node scripts/flip-type-assertions.ts [--all] <file>...

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const all = args.includes('--all');
const files = args.filter((arg) => arg !== '--all').map((file) => path.resolve(file));
if (files.length === 0) {
  throw new Error('usage: flip-type-assertions.ts [--all] <file>...');
}

const MATCHERS = [
  'toEqualTypeOf',
  'toExtend',
  'toMatchTypeOf',
  'toHaveProperty',
  'toBeAny',
  'toBeUnknown',
  'toBeNever',
  'toBeString',
  'toBeNumber',
  'toBeBoolean',
  'toBeNull',
  'toBeUndefined',
  'toBeNullable',
  'toBeFunction',
  'toBeObject',
  'toBeArray',
];
// A matcher called on what `expectTypeOf(...)` returns, at the end of its call or at the start of
// a line it was wrapped onto.
const ASSERTION = new RegExp(`(\\)|^\\s*)\\.(not\\.)?(${MATCHERS.join('|')})\\b`);

/** The folder of the tsconfig.json nearest the file: the project whose type check covers it. */
function projectOf(file: string): string {
  for (let dir = path.dirname(file); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, 'tsconfig.json'))) {
      return dir;
    }
  }
  throw new Error(`no tsconfig.json above ${file}`);
}

function typeChecks(project: string): boolean {
  return spawnSync('pnpm', ['exec', 'tsc', '--noEmit', '-p', '.'], { cwd: project }).status === 0;
}

/** The 1-based numbers of the lines git sees changed since HEAD, or undefined for every line. */
function changedLines(file: string): Set<number> | undefined {
  const cwd = path.dirname(file);
  const tracked = spawnSync('git', ['ls-files', '--error-unmatch', file], { cwd }).status === 0;
  if (all || !tracked) {
    return undefined;
  }
  const diff = execFileSync('git', ['diff', '-U0', 'HEAD', '--', file], { cwd, encoding: 'utf8' });
  const lines = new Set<number>();
  for (const [, start, count = '1'] of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    for (let line = Number(start); line < Number(start) + Number(count); line++) {
      lines.add(line);
    }
  }
  return lines;
}

let restore: (() => void) | undefined;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    restore?.();
    process.exit(130);
  });
}

let vacuous = 0;
for (const file of files) {
  const project = projectOf(file);
  if (!typeChecks(project)) {
    throw new Error(`${project} doesn't type-check as it is: fix that before flipping assertions`);
  }
  const original = readFileSync(file, 'utf8');
  restore = () => writeFileSync(file, original);
  const lines = original.split('\n');
  const changed = changedLines(file);
  let flipped = 0;
  try {
    lines.forEach((line, index) => {
      if ((changed && !changed.has(index + 1)) || !ASSERTION.test(line)) {
        return;
      }
      const mutated = [...lines];
      mutated[index] = line.replace(ASSERTION, (_, before: string, not: string, matcher: string) =>
        not ? `${before}.${matcher}` : `${before}.not.${matcher}`,
      );
      writeFileSync(file, mutated.join('\n'));
      flipped++;
      if (typeChecks(project)) {
        vacuous++;
        console.log(
          `passes flipped: ${path.relative(process.cwd(), file)}:${index + 1}: ${line.trim()}`,
        );
      }
    });
  } finally {
    restore();
    restore = undefined;
  }
  console.log(`${path.relative(process.cwd(), file)}: ${flipped} flipped`);
}
if (vacuous > 0) {
  console.log(`${vacuous} assertion(s) passed flipped`);
  process.exit(1);
}
