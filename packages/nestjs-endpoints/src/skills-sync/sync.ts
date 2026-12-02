import fs from 'node:fs';
import path from 'node:path';
import type { InstalledCopy } from './installed';
import { COPY_MARKER, isOurLink, SKILLS, SKILLS_DIR, type SkillName } from './layout';
import { clearLegacyFiles, legacySkillAt } from './legacy';

/** What the command did at a path, absolute. */
export type SyncAction =
  | { kind: 'linked'; path: string; target: string; replaced?: string }
  | { kind: 'copied'; path: string; version: string; replaced?: string }
  | { kind: 'already'; path: string }
  | { kind: 'removed'; path: string; why: string }
  /** Someone's own file, left as it is. `blocking`: a skill could not go where it was asked. */
  | { kind: 'left'; path: string; why: string; blocking: boolean };

export type SyncOptions = {
  root: string;
  /** The installed copy the links lead to. */
  source: InstalledCopy;
  /** The folders to put the skills in, relative to the root: `.claude/skills`. */
  folders: readonly string[];
  /** Makes a link to a folder; `fs.symlinkSync`'s by default. */
  symlink?: (target: string, linkPath: string) => void;
};

/** What is at `file`, without following a link. */
function entryAt(file: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(file);
  } catch {
    return undefined;
  }
}

/** The version a copy the command made is of, or nothing when `dir` is no such copy. */
function copyVersion(dir: string): string | undefined {
  try {
    return fs.readFileSync(path.join(dir, COPY_MARKER), 'utf8').trim();
  } catch {
    return undefined;
  }
}

/** Copies a skill's folder, with the file that marks it a copy of `version`. */
function copySkill(from: string, to: string, version: string): void {
  fs.cpSync(from, to, { recursive: true, dereference: true });
  fs.writeFileSync(path.join(to, COPY_MARKER), `${version}\n`);
}

/**
 * Puts skill `name` at `linkPath`: a link to the source's, or, where a link cannot be made, a
 * copy of it.
 */
function placeSkill(linkPath: string, name: SkillName, opts: SyncOptions): SyncAction {
  const { source } = opts;
  const from = path.join(source.dir, SKILLS_DIR, name);
  const { version } = source;
  // The system resolves a link's text from the real folder it is in, which is elsewhere when
  // `.claude` or `.claude/skills` is itself a link. The target stays the path through the
  // repository's own folders, from the root's real path, so that pnpm's links below the root,
  // and the store folder they name, are left out of it.
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  const realParent = fs.realpathSync(path.dirname(linkPath));
  const target = path.join(fs.realpathSync(opts.root), path.relative(opts.root, from));
  // Relative, so it holds wherever the repository is checked out.
  const text = path.relative(realParent, target);

  const existing = entryAt(linkPath);
  let replaced: string | undefined;
  let copiedBefore: string | undefined;
  if (existing?.isSymbolicLink()) {
    const current = fs.readlinkSync(linkPath);
    if (!isOurLink(realParent, current, name)) {
      return {
        kind: 'left',
        path: linkPath,
        why: `a link of its own, to ${current}`,
        blocking: true,
      };
    }
    if (current === text) {
      return { kind: 'already', path: linkPath };
    }
    replaced = `a link to ${current}`;
  } else if (existing?.isDirectory()) {
    copiedBefore = copyVersion(linkPath);
    if (copiedBefore !== undefined) {
      replaced = `a copy of nestjs-endpoints ${copiedBefore}`;
    } else {
      const legacy = legacySkillAt(linkPath, name);
      if (!legacy || 'leave' in legacy) {
        const why = legacy?.leave ?? 'a skill of its own, of the same name';
        return { kind: 'left', path: linkPath, why, blocking: true };
      }
      replaced = legacy.replace;
    }
  } else if (existing) {
    return { kind: 'left', path: linkPath, why: 'a file of its own', blocking: true };
  }

  if (existing?.isSymbolicLink()) {
    fs.unlinkSync(linkPath);
  } else if (existing) {
    fs.rmSync(linkPath, { recursive: true });
  }
  let made = false;
  try {
    (opts.symlink ?? ((linkText, at) => fs.symlinkSync(linkText, at, 'dir')))(text, linkPath);
    made = true;
  } catch {
    // Windows, without the right to make links: a copy instead.
  }
  if (made) {
    if (!fs.existsSync(linkPath)) {
      fs.unlinkSync(linkPath);
      return {
        kind: 'left',
        path: linkPath,
        why: `a link to ${text} would lead nowhere from here`,
        blocking: true,
      };
    }
    return { kind: 'linked', path: linkPath, target: text, replaced };
  }
  copySkill(from, linkPath, version);
  return copiedBefore === version
    ? { kind: 'already', path: linkPath }
    : { kind: 'copied', path: linkPath, version, replaced };
}

/**
 * Clears what an earlier version of the package left in the repository (`legacy.ts`), then puts
 * each skill in each of `folders`, as a link to the source's. A file of someone's own is never
 * touched. Returns what it did, in that order.
 */
export function syncSkills(opts: SyncOptions): SyncAction[] {
  const { root, folders } = opts;
  const actions = clearLegacyFiles(root, folders);
  for (const folder of folders) {
    for (const name of SKILLS) {
      const linkPath = path.join(root, folder, name);
      try {
        actions.push(placeSkill(linkPath, name, opts));
      } catch (error) {
        // A folder on the way that is a file, or a link that leads nowhere: the others still go.
        actions.push({
          kind: 'left',
          path: linkPath,
          why: (error as Error).message,
          blocking: true,
        });
      }
    }
  }
  return actions;
}
