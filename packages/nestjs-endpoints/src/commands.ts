import os from 'node:os';
import type { SkillsIo } from './skills-sync/command';

export const USAGE = `Usage: nestjs-endpoints <command>

Commands:
  generate <module file> [--import <module>]...
                         Writes the clients an app declares in NestjsEndpoints.forRoot({ clients }),
                         without starting it.
  skills sync [--yes] [--root <dir>]
                         Links the package's coding-agent skills into the repository's
                         .claude/skills and .agents/skills.

Run nestjs-endpoints <command> --help for a command's options.
`;

/** Where the command runs, and where it prints. */
export type CliIo = {
  cwd: string;
  /** The command's own script: `generate` runs it again under `--import`. */
  bin: string;
  out: (line: string) => void;
  err: (line: string) => void;
} & Partial<Pick<SkillsIo, 'home' | 'interactive' | 'prompts'>>;

/**
 * Runs `nestjs-endpoints` with `args`, what follows its name on the command line, and resolves
 * to its exit code. Each command is loaded only when it runs: `skills sync` may run from a cache
 * with none of the packages `generate` loads beside it.
 */
export async function runCli(args: string[], io: CliIo): Promise<number> {
  const [first] = args;
  if (first === 'skills') {
    const { runSkillsCommand } = await import('./skills-sync/command');
    return runSkillsCommand(args, {
      home: os.homedir(),
      interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
      ...io,
    });
  }
  // `generate`'s options may come before its name, as Node's argument parser reads them.
  if (args.includes('generate')) {
    const { runCommand } = await import('./codegen/command');
    return runCommand(args, io);
  }
  if (first === '--help' || first === '-h') {
    io.out(USAGE);
    return 0;
  }
  io.err(USAGE);
  return 1;
}
