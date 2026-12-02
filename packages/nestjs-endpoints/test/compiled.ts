// A project as a compiler leaves it, for the specs of what maps a compiled file to its source.

import fs from 'node:fs';
import path from 'node:path';

/** Writes `file`, with the folders above it. */
export function write(file: string, content = ''): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** A source map that names `source`, its one source. */
export const sourceMap = (source: string) =>
  JSON.stringify({ version: 3, sourceRoot: '', sources: [source], mappings: '' });

/**
 * The compiled file of `src/<rel>` in `root`: `dist/<rel>` as `.js`, with an external source map
 * that names its source, which is written too unless `source` is false.
 */
export function compiled(root: string, rel: string, opts: { source?: boolean } = {}): string {
  const js = path.join(root, 'dist', rel.replace(/\.ts$/, '.js'));
  const source = path.join(root, 'src', rel);
  write(js, `export {};\n//# sourceMappingURL=${path.basename(js)}.map\n`);
  write(`${js}.map`, sourceMap(path.relative(path.dirname(js), source)));
  if (opts.source !== false) {
    write(source);
  }
  return js;
}
