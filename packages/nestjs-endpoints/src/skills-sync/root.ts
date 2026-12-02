import fs from 'node:fs';
import path from 'node:path';

/** What is at `file`, without following a link: its `lstat`, or nothing. */
function entryAt(file: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(file);
  } catch {
    return undefined;
  }
}

/** Whether `dir` has a `package.json` that declares `workspaces`, as npm and bun read it. */
function hasWorkspaces(dir: string): boolean {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      workspaces?: unknown;
    };
    return pkg.workspaces !== undefined;
  } catch {
    return false;
  }
}

/** Whether `dir`'s `.git` is a file that names a linked worktree (`gitdir: …/worktrees/…`). */
function isLinkedWorktree(dir: string): boolean {
  const git = path.join(dir, '.git');
  if (!entryAt(git)?.isFile()) {
    return false;
  }
  const match = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(git, 'utf8'));
  // `<git dir>/worktrees/<name>`: a submodule's is `…/modules/<name>`, even in a worktree.
  return match !== null && /[\\/]worktrees[\\/][^\\/]+[\\/]?$/.test(match[1]!);
}

/** `cwd` and each folder above it, up to but not including `home`, innermost first. */
function foldersUp(cwd: string, home: string): string[] {
  const folders: string[] = [];
  for (let dir = path.resolve(cwd); dir !== path.resolve(home); dir = path.dirname(dir)) {
    folders.push(dir);
    if (path.dirname(dir) === dir) {
      break;
    }
  }
  return folders;
}

/**
 * The folders that could be the repository's root, innermost first: `cwd` and each folder above
 * it, short of `home`, that has a `.git` entry (a folder or a file), a `pnpm-workspace.yaml`, or
 * a `package.json` with `workspaces`. The walk ends at a linked worktree, which is a whole
 * checkout even when it sits inside the main one.
 */
export function findRootCandidates(cwd: string, home: string): string[] {
  const candidates: string[] = [];
  for (const dir of foldersUp(cwd, home)) {
    if (
      entryAt(path.join(dir, '.git')) ||
      entryAt(path.join(dir, 'pnpm-workspace.yaml')) ||
      hasWorkspaces(dir)
    ) {
      candidates.push(dir);
      if (isLinkedWorktree(dir)) {
        break;
      }
    }
  }
  return candidates;
}

/**
 * The root among `candidates` (innermost first, at least one): the outermost that is the
 * innermost one, or has a `package.json` or a `pnpm-workspace.yaml`. A monorepo's root wins over
 * the `.git` that `nest new` leaves in an app; a bare git folder that only holds projects does
 * not win over a project's own.
 */
export function pickRoot(candidates: readonly string[]): string {
  for (const dir of candidates.toReversed()) {
    if (
      dir === candidates[0] ||
      entryAt(path.join(dir, 'package.json')) ||
      entryAt(path.join(dir, 'pnpm-workspace.yaml'))
    ) {
      return dir;
    }
  }
  throw new Error('pickRoot() needs at least one candidate.');
}

/**
 * The repository's root as the command finds it with nothing asked, and the candidates it chose
 * from. With no candidate, the root is the nearest folder with a `package.json` short of `home`;
 * with none of those either, there is no root, and nothing is guessed.
 */
export function findRoot(
  cwd: string,
  home: string,
): { root: string | undefined; candidates: string[] } {
  const candidates = findRootCandidates(cwd, home);
  if (candidates.length > 0) {
    return { root: pickRoot(candidates), candidates };
  }
  const withPackage = foldersUp(cwd, home).find((dir) => entryAt(path.join(dir, 'package.json')));
  return { root: withPackage, candidates };
}

/**
 * The candidates inside `root`, not `root` itself, that have a `.git` folder of their own (not a
 * file, which a worktree or a submodule has): an agent started there takes it for the
 * repository's root, and never looks above it for the skills. `nest new` leaves one in an app.
 */
export function nestedGitFolders(candidates: readonly string[], root: string): string[] {
  return candidates.filter((dir) => {
    const relative = path.relative(root, dir);
    return (
      relative !== '' &&
      !relative.startsWith('..') &&
      !path.isAbsolute(relative) &&
      entryAt(path.join(dir, '.git'))?.isDirectory() === true
    );
  });
}
