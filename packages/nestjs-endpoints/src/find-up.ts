import fs from 'node:fs';
import path from 'node:path';

/** The path of `name` in `dir`, or else in the nearest folder above it that has one. */
export function findUp(dir: string, name: string): string | undefined {
  for (let current = dir; ; current = path.dirname(current)) {
    const found = path.join(current, name);
    if (fs.existsSync(found)) {
      return found;
    }
    if (path.dirname(current) === current) {
      return undefined;
    }
  }
}
