import fs from 'node:fs';
import path from 'node:path';
import { tempFolderPerTest, writePackage } from '../test/skills';
import { runCli, USAGE } from './commands';
import { SKILLS_USAGE } from './skills-sync/command';

async function cli(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(args, {
    cwd: process.cwd(),
    bin: 'cli.js',
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { code, out, err };
}

test('the usage lists both commands', () => {
  expect(USAGE).toContain('  generate <module file> [--import <module>]...');
  expect(USAGE).toContain('  skills sync [--yes] [--root <dir>]');
});

test.each([[['--help']], [['-h']]])('prints how it is used for %j, and succeeds', async (args) => {
  expect(await cli(...args)).toEqual({ code: 0, out: [USAGE], err: [] });
});

test.each([[[]], [['build']], [['skill', 'sync']]])(
  'prints how it is used for %j, and fails',
  async (args) => {
    expect(await cli(...args)).toEqual({ code: 1, out: [], err: [USAGE] });
  },
);

test('sends `generate` to its command, which prints its own usage when it lacks the file', async () => {
  expect(await cli('generate')).toEqual({
    code: 1,
    out: [],
    err: [expect.stringMatching(/^Usage: nestjs-endpoints generate <module file>/)],
  });
});

test('sends `skills` to its command', async () => {
  expect(await cli('skills', 'sync', '--help')).toEqual({ code: 0, out: [SKILLS_USAGE], err: [] });
});

describe('`skills sync`, with the wiring the bin gives it', () => {
  const home = tempFolderPerTest('ne-commands-');
  const repo = () => path.join(home(), 'repo');

  async function sync() {
    fs.mkdirSync(path.join(repo(), '.git'), { recursive: true });
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(['skills', 'sync', '--yes'], {
      cwd: repo(),
      bin: 'cli.js',
      home: home(),
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    });
    return { code, out, err };
  }

  test("links the repository's installed copy", async () => {
    writePackage(path.join(repo(), 'node_modules/nestjs-endpoints'), '3.3.0');
    const { code, out, err } = await sync();
    expect({ code, err }).toEqual({ code: 0, err: [] });
    expect(out[0]).toBe(`Root: ${repo()}`);
    expect(
      fs.readFileSync(path.join(repo(), '.claude/skills/nestjs-endpoints/SKILL.md'), 'utf8'),
    ).toContain('3.3.0');
  });

  test('fails with no copy installed in the repository', async () => {
    const { code, err } = await sync();
    expect(code).toBe(1);
    expect(err[0]).toMatch(/Install nestjs-endpoints in this repository first/);
  });
});
