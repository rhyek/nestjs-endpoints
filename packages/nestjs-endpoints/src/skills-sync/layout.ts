import path from 'node:path';

// Where the package keeps its coding-agent skills, and where `nestjs-endpoints skills sync` puts
// them in a repository.

/** The package's skills, each a folder of `agent-skills/` with its `SKILL.md`. */
export const SKILLS = ['nestjs-endpoints'] as const;
export type SkillName = (typeof SKILLS)[number];

/**
 * The skills earlier versions of the package shipped that it does not have: a copy 3.2.0 wrote,
 * or a link the command made, under one of these names is cleared (`legacy.ts`).
 */
export const RETIRED_SKILLS = ['nestjs-endpoints-refactor'] as const;
export type RetiredSkillName = (typeof RETIRED_SKILLS)[number];

/** The package's folder of skills, relative to the package's own folder. */
export const SKILLS_DIR = 'agent-skills';

/**
 * Whether a link in the folder whose real path is `realParent`, with the text `text`, is one of
 * the package's: one that leads to a folder `nestjs-endpoints/agent-skills/<name>`, or
 * `nestjs-endpoints/skills/<name>`, which pnpm links a dependency's skills from. It need not
 * lead anywhere that exists.
 */
export function isOurLink(
  realParent: string,
  text: string,
  name: SkillName | RetiredSkillName,
): boolean {
  const target = path.resolve(realParent, text).split(path.sep).join('/');
  return new RegExp(`(^|/)nestjs-endpoints/(${SKILLS_DIR}|skills)/${name}/?$`).test(target);
}

/** A folder of a repository that agents load skills from, under its root. */
export type SkillsFolder = {
  /** Relative to the root: `.claude/skills`. */
  dir: string;
  /** The agent's own folder, relative to the root: `.claude`. */
  agentDir: string;
  /** Who reads it, for the question that asks where to write. */
  hint: string;
};

export const FOLDERS: readonly SkillsFolder[] = [
  { dir: '.claude/skills', agentDir: '.claude', hint: 'Claude Code' },
  { dir: '.agents/skills', agentDir: '.agents', hint: 'Codex, and the agents that read .agents' },
];

/**
 * The file in a skill's folder that marks it a copy the command made, where it could not link:
 * it holds the version of nestjs-endpoints the copy is of.
 */
export const COPY_MARKER = '.nestjs-endpoints-copy';
