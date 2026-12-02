import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pickSource, scanRepository } from './installed';
import { COPY_MARKER, FOLDERS, type SkillsFolder } from './layout';
import { findRoot, findRootCandidates, nestedGitFolders } from './root';
import { type SyncAction, syncSkills } from './sync';

export const SKILLS_USAGE = `Usage: nestjs-endpoints skills sync [--yes] [--root <dir>]

Links the package's coding-agent skills into the repository: into .claude/skills for Claude
Code, and .agents/skills for Codex and the agents that read .agents. Each link leads to the
installed package, so the skills and the docs they read are the installed version's.

  -y, --yes       Asks nothing: the folders whose agent folder exists, or both when neither does.
  --root <dir>    The repository's root, where it is not the one the command finds.
  -h, --help      Prints this.
`;

/** The questions the command asks, each resolving to `null` when it was cancelled. */
export type SkillsPrompts = {
  /** Which of `candidates` is the repository's root; the first is the one the command found. */
  root(candidates: string[]): Promise<string | null>;
  /** Which folders to put the skills in, with `initial` chosen. */
  folders(options: readonly SkillsFolder[], initial: string[]): Promise<string[] | null>;
};

/** Where the command runs, what it can ask, and the package that runs it. */
export type SkillsIo = {
  cwd: string;
  /** The home directory, which is never a repository's root. */
  home: string;
  out: (line: string) => void;
  err: (line: string) => void;
  /** Whether a person is at a terminal to answer. */
  interactive: boolean;
  /** The questions, `@clack/prompts`' by default. */
  prompts?: SkillsPrompts;
  /** Makes a link to a folder; `fs.symlinkSync`'s by default. */
  symlink?: (target: string, linkPath: string) => void;
};

/** The questions as `@clack/prompts` asks them. Loaded only when a question is asked. */
const clackPrompts: SkillsPrompts = {
  async root(candidates) {
    const { isCancel, select } = await import('@clack/prompts');
    const answer = await select({
      message: "Which folder is the repository's root?",
      options: candidates.map((dir) => ({ value: dir, label: dir })),
      initialValue: candidates[0],
    });
    return isCancel(answer) ? null : answer;
  },
  async folders(options, initial) {
    const { isCancel, multiselect } = await import('@clack/prompts');
    const answer = await multiselect({
      message: 'Where should the skills go?',
      options: options.map((folder) => ({
        value: folder.dir,
        label: folder.dir,
        hint: folder.hint,
      })),
      initialValues: initial,
      required: true,
    });
    return isCancel(answer) ? null : answer;
  },
};

/** A shell's exit code for a command a person interrupted. */
const CANCELLED = 130;

function parse(
  args: string[],
): { yes: boolean; root: string | undefined } | 'help' | { unreadable: string } | undefined {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        yes: { type: 'boolean', short: 'y' },
        root: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    return { unreadable: (error as Error).message };
  }
  const { values, positionals } = parsed;
  if (values.help) {
    return 'help';
  }
  return positionals.length === 2 && positionals[0] === 'skills' && positionals[1] === 'sync'
    ? { yes: values.yes ?? false, root: values.root }
    : undefined;
}

/** The folders chosen with nothing asked: those whose agent folder exists, else all of them. */
export function defaultFolders(root: string): string[] {
  const found = FOLDERS.filter((folder) => fs.existsSync(path.join(root, folder.agentDir)));
  return (found.length > 0 ? found : FOLDERS).map((folder) => folder.dir);
}

/** `file`'s real path, or `file` where it has none to read. */
function realPath(file: string): string {
  try {
    return fs.realpathSync(file);
  } catch {
    return path.resolve(file);
  }
}

/** One line of output for `action`, with its path from the root. */
function describe(action: SyncAction, root: string): string {
  const where = path.relative(root, action.path);
  const replaced = 'replaced' in action && action.replaced ? ` (replaced ${action.replaced})` : '';
  switch (action.kind) {
    case 'linked':
      return `linked   ${where} -> ${action.target}${replaced}`;
    case 'copied':
      return `copied   ${where} (nestjs-endpoints ${action.version})${replaced}`;
    case 'already':
      return `already  ${where}`;
    case 'removed':
      return `removed  ${where} (${action.why})`;
    case 'left':
      return `left     ${where}: ${action.why}`;
  }
}

/**
 * Runs `nestjs-endpoints skills sync` with `args`, what follows the package's name on the
 * command line, and resolves to its exit code: 0 when every skill is in place, 1 when one could
 * not go where it was asked (or the command could not run), 130 when a question was cancelled.
 */
export async function runSkillsCommand(args: string[], io: SkillsIo): Promise<number> {
  const asked = parse(args);
  if (asked === 'help') {
    io.out(SKILLS_USAGE);
    return 0;
  }
  if (!asked || 'unreadable' in asked) {
    if (asked) {
      io.err(`nestjs-endpoints: ${asked.unreadable}`);
    }
    io.err(SKILLS_USAGE);
    return 1;
  }
  const prompts = io.prompts ?? clackPrompts;
  const ask = io.interactive && !asked.yes;

  let root: string | undefined;
  let candidates: string[];
  if (asked.root !== undefined) {
    candidates = findRootCandidates(io.cwd, io.home);
    root = path.resolve(io.cwd, asked.root);
    if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
      io.err(`nestjs-endpoints: --root ${asked.root} is not a folder.`);
      return 1;
    }
  } else {
    const found = findRoot(io.cwd, io.home);
    root = found.root;
    candidates = found.candidates;
    if (root !== undefined && ask && found.candidates.length > 1) {
      const answer = await prompts.root([root, ...found.candidates.filter((dir) => dir !== root)]);
      if (answer === null) {
        return CANCELLED;
      }
      root = answer;
    }
  }
  // The home directory and the filesystem's root hold everything: never a repository's root.
  if (
    root === undefined ||
    realPath(root) === realPath(io.home) ||
    path.dirname(realPath(root)) === realPath(root)
  ) {
    io.err(
      `nestjs-endpoints: ${root ?? io.cwd} is not a repository. Run this inside your project, ` +
        'or pass --root <dir>.',
    );
    return 1;
  }
  io.out(`Root: ${root}`);

  const scan = scanRepository(root);
  const nested = new Set([...nestedGitFolders(candidates, root), ...scan.nestedGit]);
  for (const dir of [...nested].toSorted()) {
    io.out(
      `${path.relative(root, dir)} has a .git folder of its own: an agent started there stops at it ` +
        'and does not see these skills. Delete it if it is the one nest new left.',
    );
  }

  const source = pickSource(scan.copies, root);
  if (!source) {
    const old = pickSource(scan.withoutSkills, root);
    io.err(
      old
        ? `nestjs-endpoints ${old.version} is installed in ${path.relative(root, old.dir)}, ` +
            'which has no skills to link: upgrade it, then run this again.'
        : `nestjs-endpoints: no copy of nestjs-endpoints with its skills is installed in ${root}. ` +
            'Install nestjs-endpoints in this repository first, then run this again.',
    );
    return 1;
  }

  const initial = defaultFolders(root);
  let folders = initial;
  if (ask) {
    const answer = await prompts.folders(FOLDERS, initial);
    if (answer === null) {
      return CANCELLED;
    }
    folders = answer;
  }

  const actions = syncSkills({
    root,
    source,
    folders,
    symlink: io.symlink,
  });
  for (const action of actions) {
    io.out(describe(action, root));
  }
  if (actions.some((a) => a.kind === 'linked' || a.kind === 'copied' || a.kind === 'removed')) {
    io.out(`Commit ${folders.join(' and ')}: a teammate has the skills after their own install.`);
  } else {
    io.out('Nothing to change.');
  }
  // Where a link could not be made, the skill is a copy, which an upgrade leaves behind.
  const isCopy = (action: SyncAction) =>
    action.kind === 'copied' ||
    (action.kind === 'already' && fs.existsSync(path.join(action.path, COPY_MARKER)));
  if (actions.some(isCopy)) {
    io.out(
      `Some skills are copies of nestjs-endpoints ${source.version}, where a link could not be made: run \`nestjs-endpoints skills sync\` again after you upgrade it.`,
    );
  }
  return actions.some((a) => a.kind === 'left' && a.blocking) ? 1 : 0;
}
