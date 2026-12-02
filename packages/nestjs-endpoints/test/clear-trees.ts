// Vitest's global setup for the package's specs: removes the trees `tree()` wrote
// (test/routing.ts) more than an hour before a run starts. Those of a run still going in the same
// checkout, such as a watch beside a one-off run, are left alone.

import fs from 'node:fs/promises';
import path from 'node:path';

const trees = path.resolve(import.meta.dirname, '.trees');

const AN_HOUR = 60 * 60 * 1000;

export default async function clearTrees(): Promise<void> {
  const before = Date.now() - AN_HOUR;
  let names: string[];
  try {
    names = await fs.readdir(trees);
  } catch {
    // No tree written yet.
    return;
  }
  for (const name of names) {
    const dir = path.join(trees, name);
    const { mtimeMs } = await fs.stat(dir);
    if (mtimeMs < before) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
}
