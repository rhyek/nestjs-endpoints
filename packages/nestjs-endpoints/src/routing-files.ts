import fs from 'node:fs';
import path from 'node:path';
import { sourceFileOf, sourceGoneFilter } from './compiled-source';

const endpointFileRegex = /\bendpoint\.(js|ts|mjs|mts)$/;

/** A router's file, by its name: `router.ts`. */
export const routerFileRegex = /^router\.(js|ts|mjs|mts)$/;

/**
 * Most preferred first. When two files share a stem (`a.endpoint.ts` beside a
 * compiled `a.endpoint.js`), the TypeScript one is the source.
 */
const SOURCE_EXTENSIONS = ['.ts', '.mts', '.js', '.mjs'];

/** Whether a file's name is an endpoint file's: `<name>.endpoint.ts`, or `endpoint.ts`. */
export function isEndpointFileName(name: string): boolean {
  return endpointFileRegex.test(name);
}

function isRoutingFile(name: string): boolean {
  return endpointFileRegex.test(name) || routerFileRegex.test(name);
}

/** A file as an error message names it: from the working directory. */
export function shown(file: string): string {
  return path.relative(process.cwd(), file);
}

/** A file the app runs as an error message names it: its source file, from the working directory. */
export function shownSource(file: string): string {
  return shown(sourceFileOf(file) ?? file);
}

export function stripExtension(file: string): string {
  const ext = path.extname(file);
  return ext ? file.slice(0, -ext.length) : file;
}

/**
 * Whether two paths name the same module, whatever their extensions: a file
 * can be named by its source (`.ts`) in one place and as it runs (`.js`) in
 * another.
 */
export function isSameModule(a: string, b: string): boolean {
  return stripExtension(a) === stripExtension(b);
}

/** Whether a router leaves the folder `name` alone: packages, and dot-folders such as `.git`. */
export const isSkippedDirectory = (name: string) => name === 'node_modules' || name.startsWith('.');

/**
 * What a router sees in one folder, sorted by name: its sub-folders (`true`)
 * and its endpoint and router files (`false`). Empty when the folder is not
 * there. Directories are followed through symlinks.
 */
function listRoutingEntries(dir: string): [name: string, isDirectory: boolean][] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const directories: string[] = [];
  const byStem = new Map<string, string>();
  for (const entry of entries) {
    const { name } = entry;
    let isDirectory = entry.isDirectory();
    // Only a symlink needs a stat: to what it points to.
    if (entry.isSymbolicLink()) {
      try {
        isDirectory = fs.statSync(path.join(dir, name)).isDirectory();
      } catch {
        // Dangling symlink, or deleted since the folder was read.
        continue;
      }
    }
    if (isDirectory) {
      if (!isSkippedDirectory(name)) {
        directories.push(name);
      }
    } else if (isRoutingFile(name)) {
      const stem = stripExtension(name);
      const current = byStem.get(stem);
      if (!current || extensionRank(name) < extensionRank(current)) {
        byStem.set(stem, name);
      }
    }
  }
  return [
    ...directories.map((name): [string, boolean] => [name, true]),
    ...[...byStem.values()].map((name): [string, boolean] => [name, false]),
  ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * What the router of `routerFile` imports from its folder, the folder of that
 * file, walked where the app runs: the source tree under a TypeScript loader
 * or Vitest, the compiled output otherwise. A compiled file whose source file
 * was deleted is left out.
 *
 * A folder with a router file that exports a router is a nested router, at
 * any depth: `inspect` imports the file and gives what tells it, kept by the
 * file in `nestedRouters`, and the folder is not walked further. A router
 * file that exports none, for which `inspect` gives nothing, is no router
 * file, and its folder is walked as any other, as is the router's own: a
 * router does not register itself, and no other file there is its.
 */
export async function findRouterFiles<Found>(
  routerFile: string,
  inspect: (file: string) => Promise<Found | undefined>,
): Promise<{ endpointFiles: Set<string>; nestedRouters: Map<string, Found> }> {
  const endpointFiles = new Set<string>();
  const nestedRouters = new Map<string, Found>();
  const isSourceGone = sourceGoneFilter(routerFile);
  type Entries = ReturnType<typeof listRoutingEntries>;
  /** The folders with a router file of another router, each to be inspected. */
  const undecided: { dir: string; entries: Entries; file: string }[] = [];
  const walk = (dir: string) => {
    const entries = listRoutingEntries(dir).filter(
      ([name, isDirectory]) => isDirectory || !isSourceGone(path.join(dir, name)),
    );
    // One at most: the folder's files of one name are its source and what it compiles to.
    const named = entries.find(([name, isDirectory]) => !isDirectory && routerFileRegex.test(name));
    const file = named && path.join(dir, named[0]);
    if (file && !isSameModule(file, routerFile)) {
      undecided.push({ dir, entries, file });
    } else {
      walkInto(dir, entries);
    }
  };
  const walkInto = (dir: string, entries: Entries) => {
    for (const [name, isDirectory] of entries) {
      const file = path.join(dir, name);
      if (isDirectory) {
        walk(file);
      } else if (endpointFileRegex.test(name)) {
        endpointFiles.add(file);
      }
    }
  };
  walk(path.dirname(routerFile));
  for (let folder = undecided.shift(); folder; folder = undecided.shift()) {
    const found = await inspect(folder.file);
    if (found !== undefined) {
      nestedRouters.set(folder.file, found);
    } else {
      // No router's: a folder as any other.
      walkInto(folder.dir, folder.entries);
    }
  }
  return { endpointFiles, nestedRouters };
}

/**
 * Every endpoint and router file under `dir`, as POSIX paths relative to it,
 * sorted.
 *
 * `node_modules` and dot-directories are skipped. Directories are followed
 * through symlinks, as the router's own walk follows them.
 */
export function scanRoutingFiles(dir: string): string[] {
  const files: string[] = [];
  const walk = (relDir: string) => {
    for (const [name, isDirectory] of listRoutingEntries(path.join(dir, relDir))) {
      const rel = relDir ? `${relDir}/${name}` : name;
      if (isDirectory) {
        walk(rel);
      } else {
        files.push(rel);
      }
    }
  };
  walk('');
  return files.sort();
}

function extensionRank(file: string): number {
  return SOURCE_EXTENSIONS.indexOf(path.extname(file));
}
