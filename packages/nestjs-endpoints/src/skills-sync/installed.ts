import fs from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import { SKILLS_DIR } from './layout';

/** A copy of nestjs-endpoints installed in the repository, by its logical path. */
export type InstalledCopy = { dir: string; version: string };

/** How many folders below the root the scan goes. */
const MAX_DEPTH = 6;

/** The version in `dir`'s `package.json`, or `0.0.0`. */
function versionOf(dir: string): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      version?: unknown;
    };
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** What the scan of a repository finds. */
export type RepositoryScan = {
  /** Every installed copy that has the skills. */
  copies: InstalledCopy[];
  /** Every installed copy that has none: a version that predates them. */
  withoutSkills: InstalledCopy[];
  /**
   * The folders below the root with a `.git` folder of their own that hold an installed copy,
   * at any depth: an app that uses the package sits inside a repository of its own.
   */
  nestedGit: string[];
};

/** Whether `dir` has a `.git` folder, not a file. */
function hasGitFolder(dir: string): boolean {
  try {
    return fs.lstatSync(path.join(dir, '.git')).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Looks for each `<dir>/node_modules/nestjs-endpoints`, for `<dir>` the root and each folder
 * under it, to `MAX_DEPTH` folders down. `node_modules`, dot folders and links to folders are
 * not gone into; a `.git` is only looked for. Each copy is its path through the repository's own
 * folders, never its real path: pnpm's is a folder of its store named for the version, which a
 * link must not name.
 */
export function scanRepository(root: string): RepositoryScan {
  const scan: RepositoryScan = { copies: [], withoutSkills: [], nestedGit: [] };
  /** Whether `dir`, or a folder under it, holds an installed copy. */
  const visit = (dir: string, depth: number): boolean => {
    const copy = path.join(dir, 'node_modules', 'nestjs-endpoints');
    let holdsCopy = false;
    if (fs.existsSync(copy)) {
      holdsCopy = true;
      const found = { dir: copy, version: versionOf(copy) };
      if (fs.existsSync(path.join(copy, SKILLS_DIR, 'nestjs-endpoints', 'SKILL.md'))) {
        scan.copies.push(found);
      } else {
        scan.withoutSkills.push(found);
      }
    }
    if (depth < MAX_DEPTH) {
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        // A folder it may not read holds nothing it can use.
      }
      for (const entry of entries) {
        if (entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
          holdsCopy = visit(path.join(dir, entry.name), depth + 1) || holdsCopy;
        }
      }
    }
    if (holdsCopy && depth > 0 && hasGitFolder(dir)) {
      scan.nestedGit.push(dir);
    }
    return holdsCopy;
  };
  visit(root, 0);
  scan.nestedGit.sort();
  return scan;
}

/** The installed copies that have the skills (`scanRepository`). */
export function findInstalledCopies(root: string): InstalledCopy[] {
  return scanRepository(root).copies;
}

/** A version to compare, `0.0.0` for what is none. */
const comparable = (version: string) => semver.valid(version) ?? '0.0.0';

/**
 * The copy the links lead to: the one nearest the root, which an API with no copy of its own
 * resolves to; of those as near, the highest version, then the path that sorts first.
 */
export function pickSource(
  copies: readonly InstalledCopy[],
  root: string,
): InstalledCopy | undefined {
  const depth = (copy: InstalledCopy) => path.relative(root, copy.dir).split(path.sep).length;
  return copies.toSorted(
    (a, b) =>
      depth(a) - depth(b) ||
      semver.rcompare(comparable(a.version), comparable(b.version)) ||
      (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0),
  )[0];
}
