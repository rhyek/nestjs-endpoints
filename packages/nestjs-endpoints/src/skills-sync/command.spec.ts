import fs from 'node:fs';
import path from 'node:path';
import { legacyFile, tempFolderPerTest, writeFiles, writePackage } from '../../test/skills';
import { runSkillsCommand, type SkillsIo, type SkillsPrompts, SKILLS_USAGE } from './command';

const home = tempFolderPerTest('ne-skills-command-');
const root = () => path.join(home(), 'repo');
const at = (file: string) => path.join(root(), file);
const isLink = (file: string) =>
  fs.lstatSync(at(file), { throwIfNoEntry: false })?.isSymbolicLink();

/** A repository with a `.git` and a `package.json`, and the package installed at its root. */
function repo({ installed = true } = {}) {
  fs.mkdirSync(at('.git'), { recursive: true });
  writeFiles(root(), { 'package.json': '{}' });
  if (installed) {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  }
}

/** Prompts that answer as given, and record what they were asked. */
function answering(answers: { root?: string | null; folders?: string[] | null } = {}) {
  const asked: { root?: string[]; folders?: string[] } = {};
  const prompts: SkillsPrompts = {
    async root(candidates) {
      asked.root = candidates;
      return answers.root === undefined ? candidates[0]! : answers.root;
    },
    async folders(_, initial) {
      asked.folders = initial;
      return answers.folders === undefined ? initial : answers.folders;
    },
  };
  return { prompts, asked };
}

async function run(args: string[], io: Partial<SkillsIo> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runSkillsCommand(['skills', 'sync', ...args], {
    cwd: root(),
    home: home(),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    interactive: false,
    // A person at a terminal is asked nothing in a spec that has not said so.
    prompts: answering().prompts,
    ...io,
  });
  return { code, out, err };
}

test('run from a service, links the copy at the root into the folders, and says to commit them', async () => {
  repo();
  fs.mkdirSync(at('apps/api'), { recursive: true });
  const { code, out, err } = await run([], { cwd: at('apps/api') });
  expect({ code, err }).toEqual({ code: 0, err: [] });
  expect(out).toEqual([
    `Root: ${root()}`,
    'linked   .claude/skills/nestjs-endpoints -> ../../node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints',
    'linked   .agents/skills/nestjs-endpoints -> ../../node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints',
    'Commit .claude/skills and .agents/skills: a teammate has the skills after their own install.',
  ]);
});

test('a second run says there is nothing to change', async () => {
  repo();
  await run([]);
  const { code, out } = await run([]);
  expect(code).toBe(0);
  expect(out.at(-1)).toBe('Nothing to change.');
  expect(out.filter((line) => line.startsWith('already'))).toHaveLength(2);
});

test('with nothing installed in the repository, fails and writes nothing', async () => {
  repo({ installed: false });
  const { code, out, err } = await run([]);
  expect(code).toBe(1);
  expect(out).toEqual([`Root: ${root()}`]);
  expect(err).toEqual([
    `nestjs-endpoints: no copy of nestjs-endpoints with its skills is installed in ${root()}. Install nestjs-endpoints in this repository first, then run this again.`,
  ]);
  expect(fs.readdirSync(root()).toSorted()).toEqual(['.git', 'package.json']);
});

test('where a link cannot be made, copies the skills, and says to run it again after an upgrade', async () => {
  repo();
  const symlink = () => {
    throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
  };
  const first = await run(['--yes'], { symlink });
  expect(first.code).toBe(0);
  expect(first.out).toContain('copied   .claude/skills/nestjs-endpoints (nestjs-endpoints 3.3.0)');
  expect(first.out.at(-1)).toBe(
    'Some skills are copies of nestjs-endpoints 3.3.0, where a link could not be made: run `nestjs-endpoints skills sync` again after you upgrade it.',
  );
  const again = await run(['--yes'], { symlink });
  expect(again.out.slice(-2)).toEqual([
    'Nothing to change.',
    'Some skills are copies of nestjs-endpoints 3.3.0, where a link could not be made: run `nestjs-endpoints skills sync` again after you upgrade it.',
  ]);

  writePackage(at('node_modules/nestjs-endpoints'), '3.4.0');
  const upgraded = await run(['--yes'], { symlink });
  expect(upgraded.out).toContain(
    'copied   .claude/skills/nestjs-endpoints (nestjs-endpoints 3.4.0) (replaced a copy of nestjs-endpoints 3.3.0)',
  );
});

test('with no copy installed, fails wherever the running package is', async () => {
  repo({ installed: false });
  // A copy of the package inside the repository that no `node_modules` holds.
  writePackage(at('vendor/nestjs-endpoints'), '3.3.0');
  const { code, err } = await run([]);
  expect(code).toBe(1);
  expect(err[0]).toMatch(/Install nestjs-endpoints in this repository first/);
  expect(fs.existsSync(at('.claude'))).toBe(false);
});

test('with a copy installed that predates the skills, says to upgrade it, and writes nothing', async () => {
  repo({ installed: false });
  writeFiles(at('apps/api/node_modules/nestjs-endpoints'), {
    'package.json': JSON.stringify({ name: 'nestjs-endpoints', version: '3.2.0' }),
  });
  const { code, err } = await run([]);
  expect(code).toBe(1);
  expect(err).toEqual([
    'nestjs-endpoints 3.2.0 is installed in apps/api/node_modules/nestjs-endpoints, which has no skills to link: upgrade it, then run this again.',
  ]);
  expect(fs.existsSync(at('.claude'))).toBe(false);
});

test("leaves someone's own skill, says so, and fails", async () => {
  repo();
  writeFiles(root(), { '.claude/skills/nestjs-endpoints/SKILL.md': 'mine\n' });
  fs.mkdirSync(at('.agents'));
  const { code, out } = await run([]);
  expect(code).toBe(1);
  expect(out).toContain(
    'left     .claude/skills/nestjs-endpoints: a skill of its own, of the same name',
  );
  expect(isLink('.agents/skills/nestjs-endpoints')).toBe(true);
});

test('succeeds when what it left blocks no skill: a 3.2.0 rules file edited since', async () => {
  repo();
  writeFiles(root(), {
    '.claude/rules/nestjs-endpoints.md': `${legacyFile('rules')}One line of my own.\n`,
  });
  const { code, out } = await run([]);
  expect(code).toBe(0);
  expect(out).toContain(
    'left     .claude/rules/nestjs-endpoints.md: edited since nestjs-endpoints 3.2.0 wrote it; the skills replace it, so delete it unless you keep it on purpose',
  );
  expect(isLink('.claude/skills/nestjs-endpoints')).toBe(true);
});

test("removes the package's link to a skill it does not have, says so, and succeeds", async () => {
  repo();
  fs.mkdirSync(at('.claude/skills'), { recursive: true });
  fs.symlinkSync(
    '../../node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints-refactor',
    at('.claude/skills/nestjs-endpoints-refactor'),
  );
  const { code, out } = await run([]);
  expect(code).toBe(0);
  expect(out).toContain(
    'removed  .claude/skills/nestjs-endpoints-refactor (the package has no such skill)',
  );
  expect(isLink('.claude/skills/nestjs-endpoints-refactor')).toBeUndefined();
});

describe('the folders', () => {
  test('with no terminal, are those whose agent folder exists', async () => {
    repo();
    fs.mkdirSync(at('.agents'));
    await run([]);
    expect(isLink('.agents/skills/nestjs-endpoints')).toBe(true);
    expect(fs.existsSync(at('.claude'))).toBe(false);
  });

  test('with no terminal and neither agent folder, are both', async () => {
    repo();
    await run([]);
    expect(isLink('.claude/skills/nestjs-endpoints')).toBe(true);
    expect(isLink('.agents/skills/nestjs-endpoints')).toBe(true);
  });

  test('with a terminal, are asked for, with the ones found chosen, and the answer is used', async () => {
    repo();
    fs.mkdirSync(at('.claude'));
    const { prompts, asked } = answering({ folders: ['.agents/skills'] });
    expect((await run([], { interactive: true, prompts })).code).toBe(0);
    expect(asked.folders).toEqual(['.claude/skills']);
    expect(isLink('.agents/skills/nestjs-endpoints')).toBe(true);
    expect(fs.existsSync(at('.claude/skills'))).toBe(false);
  });

  test('with --yes, are not asked for', async () => {
    repo();
    const { prompts, asked } = answering();
    expect((await run(['--yes'], { interactive: true, prompts })).code).toBe(0);
    expect(asked).toEqual({});
    expect(isLink('.claude/skills/nestjs-endpoints')).toBe(true);
  });

  test('cancelled, end the command with 130 and nothing written', async () => {
    repo();
    const { prompts } = answering({ folders: null });
    expect((await run([], { interactive: true, prompts })).code).toBe(130);
    expect(fs.readdirSync(root()).toSorted()).toEqual(['.git', 'node_modules', 'package.json']);
  });
});

describe('the root', () => {
  /** A monorepo with the `.git` `nest new` left in its app. */
  function monorepo() {
    repo();
    fs.mkdirSync(at('apps/api/.git'), { recursive: true });
    writeFiles(root(), { 'apps/api/package.json': '{}' });
  }

  test("warns of an app's own .git folder below it, after the root line, and still succeeds", async () => {
    monorepo();
    const { code, out } = await run([], { cwd: at('apps/api') });
    expect(code).toBe(0);
    expect(out.slice(0, 2)).toEqual([
      `Root: ${root()}`,
      'apps/api has a .git folder of its own: an agent started there stops at it and does not see these skills. Delete it if it is the one nest new left.',
    ]);
  });

  test('warns of nothing with no .git below it', async () => {
    repo();
    fs.mkdirSync(at('apps/api'), { recursive: true });
    const { out } = await run([], { cwd: at('apps/api') });
    expect(out.filter((line) => line.includes('.git folder'))).toEqual([]);
  });

  test('with a terminal and more than one candidate, is asked for, the one found first', async () => {
    monorepo();
    const { prompts, asked } = answering({ root: at('apps/api') });
    const { out } = await run([], { cwd: at('apps/api'), interactive: true, prompts });
    expect(asked.root).toEqual([root(), at('apps/api')]);
    expect(out[0]).toBe(`Root: ${at('apps/api')}`);
  });

  test('is not asked for with one candidate, or with --yes', async () => {
    repo();
    const one = answering();
    await run([], { interactive: true, prompts: one.prompts });
    expect(one.asked.root).toBeUndefined();

    monorepo();
    const yes = answering();
    const { out } = await run(['--yes'], {
      cwd: at('apps/api'),
      interactive: true,
      prompts: yes.prompts,
    });
    expect(yes.asked.root).toBeUndefined();
    expect(out[0]).toBe(`Root: ${root()}`);
  });

  test('cancelled, ends the command with 130', async () => {
    monorepo();
    const { prompts } = answering({ root: null });
    expect((await run([], { cwd: at('apps/api'), interactive: true, prompts })).code).toBe(130);
    expect(fs.existsSync(at('.claude'))).toBe(false);
  });

  test('--root states it, and nothing is asked', async () => {
    monorepo();
    writePackage(at('apps/api/node_modules/nestjs-endpoints'), '3.3.0');
    const { prompts, asked } = answering();
    const { out } = await run(['--root', '.', '--yes'], { cwd: at('apps/api'), prompts });
    expect(asked.root).toBeUndefined();
    expect(out[0]).toBe(`Root: ${at('apps/api')}`);
    expect(fs.readlinkSync(at('apps/api/.claude/skills/nestjs-endpoints'))).toBe(
      '../../node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints',
    );
  });

  test('--root that is not a folder fails', async () => {
    repo();
    const { code, err } = await run(['--root', 'nowhere']);
    expect(code).toBe(1);
    expect(err).toEqual(['nestjs-endpoints: --root nowhere is not a folder.']);
  });
});

test.each([[['--help']], [['-h']]])('prints how it is used for %j, and succeeds', async (args) => {
  expect(await run(args)).toEqual({ code: 0, out: [SKILLS_USAGE], err: [] });
});

test('for an option it does not have, prints what it could not read, then how it is used', async () => {
  const { code, err } = await run(['--force']);
  expect(code).toBe(1);
  expect(err).toEqual([
    expect.stringMatching(/^nestjs-endpoints: Unknown option '--force'/),
    SKILLS_USAGE,
  ]);
});

test('for a command it does not have, prints how it is used, and fails', async () => {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runSkillsCommand(['skills', 'add'], {
    cwd: home(),
    home: home(),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    interactive: false,
  });
  expect({ code, out, err }).toEqual({ code: 1, out: [], err: [SKILLS_USAGE] });
});

describe('never the home directory, never a guess', () => {
  const notARepository = (dir: string) =>
    `nestjs-endpoints: ${dir} is not a repository. Run this inside your project, or pass --root <dir>.`;

  test('run from the home directory, fails and writes nothing', async () => {
    // A home with a package.json and a .git of its own, as some are.
    writeFiles(home(), { 'package.json': '{}' });
    fs.mkdirSync(path.join(home(), '.git'));
    const { code, out, err } = await run([], { cwd: home() });
    expect({ code, out, err }).toEqual({ code: 1, out: [], err: [notARepository(home())] });
    expect(fs.existsSync(path.join(home(), '.claude'))).toBe(false);
  });

  test('with --root the home directory or the filesystem root, fails', async () => {
    repo();
    expect((await run(['--root', home()])).err).toEqual([notARepository(home())]);
    expect((await run(['--root', path.parse(home()).root])).err).toEqual([
      notARepository(path.parse(home()).root),
    ]);
    expect(fs.existsSync(at('.claude'))).toBe(false);
  });

  test('with no candidate and no package.json above the working directory, fails', async () => {
    fs.mkdirSync(at('loose'), { recursive: true });
    const { code, err } = await run([], { cwd: at('loose') });
    expect(code).toBe(1);
    expect(err).toEqual([notARepository(at('loose'))]);
    expect(fs.readdirSync(at('loose'))).toEqual([]);
  });
});

describe('--root', () => {
  test('may be an absolute path', async () => {
    repo();
    fs.mkdirSync(at('apps/api'), { recursive: true });
    const { code, out } = await run(['--root', root()], { cwd: at('apps/api') });
    expect(code).toBe(0);
    expect(out[0]).toBe(`Root: ${root()}`);
    expect(isLink('.claude/skills/nestjs-endpoints')).toBe(true);
  });

  test("may be outside the working directory's repository", async () => {
    repo();
    const other = path.join(home(), 'other');
    fs.mkdirSync(path.join(other, '.git'), { recursive: true });
    writePackage(path.join(other, 'node_modules/nestjs-endpoints'), '3.4.0');
    const { code, out } = await run(['--root', '../other'], { cwd: root() });
    expect(code).toBe(0);
    expect(out[0]).toBe(`Root: ${other}`);
    expect(
      fs.readFileSync(path.join(other, '.claude/skills/nestjs-endpoints/SKILL.md'), 'utf8'),
    ).toContain('3.4.0');
    expect(fs.existsSync(at('.claude'))).toBe(false);
  });
});

describe('the warning of a .git folder below the root', () => {
  const warning = (dir: string) =>
    `${dir} has a .git folder of its own: an agent started there stops at it and does not see these skills. Delete it if it is the one nest new left.`;

  test('is given run from the root, for an app with its own copy inside it', async () => {
    repo();
    fs.mkdirSync(at('apps/api/.git'), { recursive: true });
    writePackage(at('apps/api/node_modules/nestjs-endpoints'), '3.3.0');
    // A nested repository with no copy of the package in it, and a .git file, are no concern.
    fs.mkdirSync(at('tools/other/.git'), { recursive: true });
    writeFiles(root(), { 'libs/x/.git': 'gitdir: ../../.git/modules/x\n' });
    writePackage(at('libs/x/node_modules/nestjs-endpoints'), '3.3.0');
    const { code, out } = await run([]);
    expect(code).toBe(0);
    expect(out.slice(0, 2)).toEqual([`Root: ${root()}`, warning('apps/api')]);
    expect(out.filter((line) => line.includes('.git folder'))).toEqual([warning('apps/api')]);
  });

  test('is given once, run from inside that app', async () => {
    repo();
    fs.mkdirSync(at('apps/api/.git'), { recursive: true });
    writeFiles(root(), { 'apps/api/package.json': '{}' });
    writePackage(at('apps/api/node_modules/nestjs-endpoints'), '3.3.0');
    const { out } = await run([], { cwd: at('apps/api') });
    expect(out.filter((line) => line.includes('.git folder'))).toEqual([warning('apps/api')]);
  });
});

describe('a filesystem error while placing a skill', () => {
  test("is that skill's, and the rest is done and printed", async () => {
    repo();
    writeFiles(root(), {
      '.claude/rules/nestjs-endpoints.md': legacyFile('rules'),
      // A file where the folder of skills goes.
      '.claude/skills': 'not a folder\n',
    });
    fs.mkdirSync(at('.agents'));
    const { code, out } = await run([]);
    expect(code).toBe(1);
    expect(out).toContain(
      'removed  .claude/rules/nestjs-endpoints.md (written by nestjs-endpoints 3.2.0)',
    );
    expect(out).toContainEqual(
      expect.stringMatching(/^left {5}\.claude\/skills\/nestjs-endpoints: EEXIST/),
    );
    expect(isLink('.agents/skills/nestjs-endpoints')).toBe(true);
  });

  test("from an agent folder that is a link leading nowhere, is that skill's", async () => {
    repo();
    fs.symlinkSync('../gone', at('.claude'));
    fs.mkdirSync(at('.agents'));
    const { prompts } = answering({ folders: ['.claude/skills', '.agents/skills'] });
    const { code, out } = await run([], { prompts, interactive: true });
    expect(code).toBe(1);
    expect(out).toContainEqual(
      expect.stringMatching(/^left {5}\.claude\/skills\/nestjs-endpoints: E[A-Z]+:/),
    );
    expect(isLink('.agents/skills/nestjs-endpoints')).toBe(true);
  });
});
