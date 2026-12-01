import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  FOLDERS,
  isOurLink,
  RETIRED_SKILLS,
  type RetiredSkillName,
  SKILLS,
  type SkillName,
} from './layout';
import type { SyncAction } from './sync';

// The files nestjs-endpoints 3.2.0 wrote into a repository from its `postinstall`, and how to
// tell one it wrote, as it wrote it, from one someone edited or wrote themselves. Each carries a
// banner with the SHA-256 of the rest of the file. And the links the command made to a skill the
// package does not have (`RETIRED_SKILLS`).

/** 3.2.0's rules file, relative to the root. */
export const LEGACY_RULES_FILE = '.claude/rules/nestjs-endpoints.md';

/** The folders, relative to the root, that 3.2.0 wrote a copy of each skill into. */
export const LEGACY_SKILL_ROOTS = ['.claude/skills', '.agents/skills', '.cursor/skills'] as const;

/** A skill 3.2.0 wrote a copy of. */
export type LegacySkillName = SkillName | RetiredSkillName;

/** A file 3.2.0 wrote: as it wrote it, or edited since. */
export type LegacyState = 'unedited' | 'edited';

const WRITTEN_BY = 'written by nestjs-endpoints 3.2.0';
const NO_SUCH_SKILL = 'the package has no such skill';

/** What is at `file`, without following a link. */
function lstat(file: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(file);
  } catch {
    return undefined;
  }
}

const hash = (text: string) => crypto.createHash('sha256').update(text).digest('hex');

/** The rules file: its banner is an HTML comment on line 1, with the hash of the lines after. */
function readRules(text: string): LegacyState | undefined {
  const newline = text.indexOf('\n');
  const match = /^<!-- nestjs-endpoints rules v\S+ sha256:([0-9a-f]{64}) .* -->$/.exec(
    newline === -1 ? text : text.slice(0, newline),
  );
  if (!match) {
    return undefined;
  }
  return hash(text.slice(newline + 1)) === match[1] ? 'unedited' : 'edited';
}

/**
 * A skill's `SKILL.md`: its banner is a YAML comment on line 2, inside the frontmatter, with the
 * hash of the file without that line.
 */
function readSkill(text: string, name: LegacySkillName): LegacyState | undefined {
  const lines = text.split('\n');
  const banner = new RegExp(`^# ${name} skill v\\S+ sha256:([0-9a-f]{64}) .*$`);
  const match = lines[0] === '---' ? banner.exec(lines[1] ?? '') : null;
  if (!match) {
    return undefined;
  }
  return hash([lines[0], ...lines.slice(2)].join('\n')) === match[1] ? 'unedited' : 'edited';
}

/**
 * Whether `file`, the rules file or skill `kind`'s `SKILL.md`, is one 3.2.0 wrote, and whether
 * it was edited since; nothing when there is no such file, or it has no banner. 3.2.0 wrote LF
 * line endings, and hashed that text: a checkout that turned them into CRLF (`core.autocrlf`)
 * is read as LF.
 */
export function readLegacyFile(
  file: string,
  kind: 'rules' | LegacySkillName,
): LegacyState | undefined {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  } catch {
    return undefined;
  }
  return kind === 'rules' ? readRules(text) : readSkill(text, kind);
}

/**
 * Whether `dir`, a skill's folder, is a copy 3.2.0 wrote, as it wrote it: a folder (not a link)
 * holding its `SKILL.md` alone, unedited.
 */
function isUneditedLegacySkill(dir: string, name: LegacySkillName): boolean {
  return (
    lstat(dir)?.isDirectory() === true &&
    fs.readdirSync(dir).join('/') === 'SKILL.md' &&
    readLegacyFile(path.join(dir, 'SKILL.md'), name) === 'unedited'
  );
}

/** Removes `dir` when it is an empty folder. */
function removeIfEmpty(dir: string): void {
  try {
    if (fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir);
    }
  } catch {
    // Not there, or not a folder.
  }
}

/**
 * What to do with `dir`, a skill's folder where a link is to go, when 3.2.0 wrote a `SKILL.md`
 * into it: replace it, when it is as 3.2.0 wrote it, or leave it, and why. Nothing when it is no
 * folder of 3.2.0's.
 */
export function legacySkillAt(
  dir: string,
  name: LegacySkillName,
): { replace: string } | { leave: string } | undefined {
  if (isUneditedLegacySkill(dir, name)) {
    return { replace: 'the copy nestjs-endpoints 3.2.0 wrote' };
  }
  const state = readLegacyFile(path.join(dir, 'SKILL.md'), name);
  if (state === 'edited') {
    return { leave: 'its SKILL.md was edited since nestjs-endpoints 3.2.0 wrote it' };
  }
  if (state === 'unedited') {
    return { leave: 'it holds files besides the SKILL.md nestjs-endpoints 3.2.0 wrote' };
  }
  return undefined;
}

/**
 * Removes `dir`, a skill's folder (not a link), when it is the copy 3.2.0 wrote, as it wrote it.
 * One edited since is left, and reported; one 3.2.0 did not write is no concern of this.
 */
function clearLegacyCopy(dir: string, name: LegacySkillName): SyncAction | undefined {
  const legacy = legacySkillAt(dir, name);
  if (legacy && 'replace' in legacy) {
    fs.rmSync(dir, { recursive: true });
    removeIfEmpty(path.dirname(dir));
    return { kind: 'removed', path: dir, why: WRITTEN_BY };
  }
  return legacy && { kind: 'left', path: dir, why: legacy.leave, blocking: false };
}

/**
 * Removes what is at `dir`, retired skill `name`'s place in `skillsRoot` (relative to the root),
 * when the package put it there: the copy 3.2.0 wrote (`clearLegacyCopy`), or, in a folder the
 * command links into, a link of the package's, wherever it leads. A link or a folder of
 * someone's own is no concern of this.
 */
function clearRetiredSkill(
  dir: string,
  name: RetiredSkillName,
  skillsRoot: string,
): SyncAction | undefined {
  const entry = lstat(dir);
  if (entry?.isDirectory()) {
    return clearLegacyCopy(dir, name);
  }
  if (
    entry?.isSymbolicLink() &&
    FOLDERS.some((folder) => folder.dir === skillsRoot) &&
    isOurLink(fs.realpathSync(path.dirname(dir)), fs.readlinkSync(dir), name)
  ) {
    fs.unlinkSync(dir);
    removeIfEmpty(path.dirname(dir));
    return { kind: 'removed', path: dir, why: NO_SUCH_SKILL };
  }
  return undefined;
}

/**
 * Removes what an earlier version of the package wrote and nobody edited since: 3.2.0's rules
 * file; its copies of the skills in the folders the skills do not go in (`folders`, relative to
 * the root), which are always `.cursor/skills`'s; and, in every folder, what the package put
 * there of a skill it does not have (`clearRetiredSkill`). An edited one is left, and reported. A
 * copy of a skill the package has, in one of `folders`, is the link's to replace
 * (`legacySkillAt`).
 */
export function clearLegacyFiles(root: string, folders: readonly string[]): SyncAction[] {
  const actions: SyncAction[] = [];
  /** Runs `step` for `file`; a filesystem error is reported for that file, and the rest goes on. */
  const attempt = (file: string, step: () => SyncAction | undefined) => {
    try {
      const action = step();
      if (action) {
        actions.push(action);
      }
    } catch (error) {
      actions.push({ kind: 'left', path: file, why: (error as Error).message, blocking: true });
    }
  };
  const rules = path.join(root, LEGACY_RULES_FILE);
  attempt(rules, () => {
    const state = readLegacyFile(rules, 'rules');
    if (state === 'unedited') {
      fs.rmSync(rules);
      removeIfEmpty(path.dirname(rules));
      return { kind: 'removed', path: rules, why: WRITTEN_BY };
    }
    if (state === 'edited') {
      return {
        kind: 'left',
        path: rules,
        why: 'edited since nestjs-endpoints 3.2.0 wrote it; the skills replace it, so delete it unless you keep it on purpose',
        blocking: false,
      };
    }
    return undefined;
  });
  for (const skillsRoot of LEGACY_SKILL_ROOTS) {
    if (!folders.includes(skillsRoot)) {
      for (const name of SKILLS) {
        const dir = path.join(root, skillsRoot, name);
        // A link is no copy of 3.2.0's: it may be the command's own, from an earlier run.
        attempt(dir, () => (lstat(dir)?.isDirectory() ? clearLegacyCopy(dir, name) : undefined));
      }
    }
    for (const name of RETIRED_SKILLS) {
      const dir = path.join(root, skillsRoot, name);
      attempt(dir, () => clearRetiredSkill(dir, name, skillsRoot));
    }
  }
  return actions;
}
