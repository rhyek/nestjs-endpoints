import fs from 'node:fs';
import path from 'node:path';
import {
  installWithPnpm,
  legacyFile,
  tempFolderPerTest,
  writeFiles,
  writePackage,
} from '../../test/skills';
import { findInstalledCopies, pickSource } from './installed';
import { COPY_MARKER } from './layout';
import { type SyncAction, type SyncOptions, syncSkills } from './sync';

const temp = tempFolderPerTest('ne-skills-sync-');
const root = () => path.join(temp(), 'repo');
const at = (file: string) => path.join(root(), file);
const read = (file: string) => fs.readFileSync(at(file), 'utf8');
const exists = (file: string) => fs.existsSync(at(file));
const linkText = (file: string) => fs.readlinkSync(at(file));

const BOTH = ['.claude/skills', '.agents/skills'];

/** Runs the sync with the source found in the repository, and its actions by path from the root. */
function sync(options: Partial<SyncOptions> = {}) {
  const source = pickSource(findInstalledCopies(root()), root());
  if (!source) {
    throw new Error('the spec installed no copy of the package');
  }
  const actions = syncSkills({
    root: root(),
    source,
    folders: BOTH,
    ...options,
  });
  return actions.map((action) => ({ ...action, path: path.relative(root(), action.path) }));
}

const kinds = (actions: SyncAction[]) => actions.map((a) => `${a.kind} ${a.path}`);

const HOISTED = '../../node_modules/nestjs-endpoints/agent-skills';

beforeEach(() => {
  fs.mkdirSync(root());
});

describe('with a copy installed in the repository', () => {
  test('links each skill into each folder, relative to the link', () => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
    expect(sync()).toEqual([
      {
        kind: 'linked',
        path: '.claude/skills/nestjs-endpoints',
        target: `${HOISTED}/nestjs-endpoints`,
      },
      {
        kind: 'linked',
        path: '.agents/skills/nestjs-endpoints',
        target: `${HOISTED}/nestjs-endpoints`,
      },
    ]);
    expect(read('.claude/skills/nestjs-endpoints/SKILL.md')).toContain('nestjs-endpoints 3.3.0');
    expect(read('.agents/skills/nestjs-endpoints/docs/llms.txt')).toContain('3.3.0');
  });

  test('a second run changes nothing, and says so', () => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
    sync();
    expect(kinds(sync())).toEqual([
      'already .claude/skills/nestjs-endpoints',
      'already .agents/skills/nestjs-endpoints',
    ]);
  });

  test("with pnpm, links through the service's own path, never the store's", () => {
    installWithPnpm(root(), at('apps/api'), '3.3.0');
    const linked = sync({ folders: ['.claude/skills'] });
    expect(linked[0]).toMatchObject({
      target: '../../apps/api/node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints',
    });
    expect(linkText('.claude/skills/nestjs-endpoints')).not.toContain('.pnpm');
  });

  test('the link still leads to the skill and its docs once the package is upgraded in place', () => {
    const old = installWithPnpm(root(), at('apps/api'), '3.3.0');
    sync({ folders: ['.claude/skills'] });
    installWithPnpm(root(), at('apps/api'), '3.4.0');
    fs.rmSync(old, { recursive: true });
    expect(read('.claude/skills/nestjs-endpoints/SKILL.md')).toContain('nestjs-endpoints 3.4.0');
    expect(read('.claude/skills/nestjs-endpoints/docs/llms.txt')).toBe(
      '# nestjs-endpoints 3.4.0\n',
    );
    expect(kinds(sync({ folders: ['.claude/skills'] }))[0]).toBe(
      'already .claude/skills/nestjs-endpoints',
    );
  });

  test('replaces a link of the package that leads to another place, even nowhere', () => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
    fs.mkdirSync(at('.claude/skills'), { recursive: true });
    // A link into a copy that is gone, by the folder pnpm links skills from.
    const stale = '../../gone/node_modules/nestjs-endpoints/skills/nestjs-endpoints';
    fs.symlinkSync(stale, at('.claude/skills/nestjs-endpoints'), 'dir');
    expect(sync({ folders: ['.claude/skills'] })[0]).toEqual({
      kind: 'linked',
      path: '.claude/skills/nestjs-endpoints',
      target: `${HOISTED}/nestjs-endpoints`,
      replaced: `a link to ${stale}`,
    });
    expect(read('.claude/skills/nestjs-endpoints/SKILL.md')).toContain('3.3.0');
  });

  test("leaves someone's own skill of the same name, and does the rest", () => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
    writeFiles(root(), { '.claude/skills/nestjs-endpoints/SKILL.md': 'mine\n' });
    expect(sync()).toEqual([
      {
        kind: 'left',
        path: '.claude/skills/nestjs-endpoints',
        why: 'a skill of its own, of the same name',
        blocking: true,
      },
      expect.objectContaining({ kind: 'linked', path: '.agents/skills/nestjs-endpoints' }),
    ]);
    expect(read('.claude/skills/nestjs-endpoints/SKILL.md')).toBe('mine\n');
  });

  test("leaves a link of someone's own of the same name, and does the rest", () => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
    fs.mkdirSync(at('.agents/skills'), { recursive: true });
    fs.symlinkSync('../../my-skills/endpoints', at('.agents/skills/nestjs-endpoints'));
    expect(sync()).toEqual([
      expect.objectContaining({ kind: 'linked', path: '.claude/skills/nestjs-endpoints' }),
      {
        kind: 'left',
        path: '.agents/skills/nestjs-endpoints',
        why: 'a link of its own, to ../../my-skills/endpoints',
        blocking: true,
      },
    ]);
    expect(linkText('.agents/skills/nestjs-endpoints')).toBe('../../my-skills/endpoints');
  });

  test('copies the skills where a link cannot be made, and keeps the copy while it is current', () => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
    const symlink = () => {
      throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    };
    expect(sync({ folders: ['.claude/skills'], symlink })[0]).toEqual({
      kind: 'copied',
      path: '.claude/skills/nestjs-endpoints',
      version: '3.3.0',
    });
    expect(fs.lstatSync(at('.claude/skills/nestjs-endpoints')).isDirectory()).toBe(true);
    expect(read(`.claude/skills/nestjs-endpoints/${COPY_MARKER}`)).toBe('3.3.0\n');
    expect(read('.claude/skills/nestjs-endpoints/docs/llms.txt')).toContain('3.3.0');
    expect(kinds(sync({ folders: ['.claude/skills'], symlink }))[0]).toBe(
      'already .claude/skills/nestjs-endpoints',
    );
    // An upgrade replaces the copy with one of the new version.
    writePackage(at('node_modules/nestjs-endpoints'), '3.4.0');
    expect(sync({ folders: ['.claude/skills'], symlink })[0]).toEqual({
      kind: 'copied',
      path: '.claude/skills/nestjs-endpoints',
      version: '3.4.0',
      replaced: 'a copy of nestjs-endpoints 3.3.0',
    });
    expect(read('.claude/skills/nestjs-endpoints/SKILL.md')).toContain('3.4.0');
    // Once a link can be made, it replaces the copy.
    expect(sync({ folders: ['.claude/skills'] })[0]).toMatchObject({
      kind: 'linked',
      replaced: 'a copy of nestjs-endpoints 3.4.0',
    });
  });
});

describe('what 3.2.0 wrote', () => {
  beforeEach(() => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  });

  test('removes its unedited rules file, and the rules folder it leaves empty', () => {
    writeFiles(root(), { '.claude/rules/nestjs-endpoints.md': legacyFile('rules') });
    expect(sync({ folders: ['.claude/skills'] })[0]).toEqual({
      kind: 'removed',
      path: '.claude/rules/nestjs-endpoints.md',
      why: 'written by nestjs-endpoints 3.2.0',
    });
    expect(exists('.claude/rules')).toBe(false);
  });

  test('replaces its unedited skill copies with links, and removes them from the other folders', () => {
    const copies = (dir: string) => ({
      [`${dir}/nestjs-endpoints/SKILL.md`]: legacyFile('nestjs-endpoints'),
      [`${dir}/nestjs-endpoints-refactor/SKILL.md`]: legacyFile('nestjs-endpoints-refactor'),
    });
    writeFiles(root(), {
      ...copies('.claude/skills'),
      ...copies('.agents/skills'),
      ...copies('.cursor/skills'),
    });
    expect(sync({ folders: ['.claude/skills'] })).toEqual([
      {
        kind: 'removed',
        path: '.claude/skills/nestjs-endpoints-refactor',
        why: 'written by nestjs-endpoints 3.2.0',
      },
      {
        kind: 'removed',
        path: '.agents/skills/nestjs-endpoints',
        why: 'written by nestjs-endpoints 3.2.0',
      },
      {
        kind: 'removed',
        path: '.agents/skills/nestjs-endpoints-refactor',
        why: 'written by nestjs-endpoints 3.2.0',
      },
      {
        kind: 'removed',
        path: '.cursor/skills/nestjs-endpoints',
        why: 'written by nestjs-endpoints 3.2.0',
      },
      {
        kind: 'removed',
        path: '.cursor/skills/nestjs-endpoints-refactor',
        why: 'written by nestjs-endpoints 3.2.0',
      },
      {
        kind: 'linked',
        path: '.claude/skills/nestjs-endpoints',
        target: `${HOISTED}/nestjs-endpoints`,
        replaced: 'the copy nestjs-endpoints 3.2.0 wrote',
      },
    ]);
    expect(exists('.claude/skills/nestjs-endpoints-refactor')).toBe(false);
    expect(exists('.agents/skills')).toBe(false);
    expect(exists('.cursor/skills')).toBe(false);
    expect(exists('.agents')).toBe(true);
    expect(read('.claude/skills/nestjs-endpoints/SKILL.md')).toContain('3.3.0');
  });

  test('leaves the files edited since, and reports them', () => {
    const own = 'One line of my own.\n';
    writeFiles(root(), {
      '.claude/rules/nestjs-endpoints.md': legacyFile('rules') + own,
      '.claude/skills/nestjs-endpoints/SKILL.md': legacyFile('nestjs-endpoints') + own,
      '.cursor/skills/nestjs-endpoints/SKILL.md': legacyFile('nestjs-endpoints') + own,
    });
    expect(sync({ folders: ['.claude/skills'] })).toEqual([
      {
        kind: 'left',
        path: '.claude/rules/nestjs-endpoints.md',
        why: 'edited since nestjs-endpoints 3.2.0 wrote it; the skills replace it, so delete it unless you keep it on purpose',
        blocking: false,
      },
      {
        kind: 'left',
        path: '.cursor/skills/nestjs-endpoints',
        why: 'its SKILL.md was edited since nestjs-endpoints 3.2.0 wrote it',
        blocking: false,
      },
      {
        kind: 'left',
        path: '.claude/skills/nestjs-endpoints',
        why: 'its SKILL.md was edited since nestjs-endpoints 3.2.0 wrote it',
        blocking: true,
      },
    ]);
    expect(read('.claude/rules/nestjs-endpoints.md')).toContain(own);
  });

  test('leaves a link of its own in a folder not chosen', () => {
    sync();
    expect(kinds(sync({ folders: ['.claude/skills'] }))).toEqual([
      'already .claude/skills/nestjs-endpoints',
    ]);
    expect(fs.lstatSync(at('.agents/skills/nestjs-endpoints')).isSymbolicLink()).toBe(true);
  });
});

describe('an agent folder that is itself a link', () => {
  beforeEach(() => {
    installWithPnpm(root(), root(), '3.3.0');
  });

  test.each([
    ['.claude', '../shared/claude', 'shared/claude'],
    ['.claude/skills', '../../tools/agent/skills', 'tools/agent/skills'],
  ])('%s -> %s: the link leads to the skill from where it really is', (linked, text, real) => {
    fs.mkdirSync(path.join(temp(), real), { recursive: true });
    fs.mkdirSync(path.dirname(at(linked)), { recursive: true });
    fs.symlinkSync(path.relative(path.dirname(at(linked)), path.join(temp(), real)), at(linked));
    expect(text).toBe(fs.readlinkSync(at(linked)));

    const [action] = sync({ folders: ['.claude/skills'] });
    expect(action).toMatchObject({ kind: 'linked', path: '.claude/skills/nestjs-endpoints' });
    expect(read('.claude/skills/nestjs-endpoints/SKILL.md')).toContain('nestjs-endpoints 3.3.0');
    expect(linkText('.claude/skills/nestjs-endpoints')).not.toContain('.pnpm');
    expect(kinds(sync({ folders: ['.claude/skills'] }))[0]).toBe(
      'already .claude/skills/nestjs-endpoints',
    );
  });

  test('a link that would lead nowhere is removed, and reported', () => {
    const [action] = sync({
      folders: ['.claude/skills'],
      symlink: (_, at) => fs.symlinkSync('nowhere', at, 'dir'),
    });
    expect(action).toEqual({
      kind: 'left',
      path: '.claude/skills/nestjs-endpoints',
      why: `a link to ${HOISTED}/nestjs-endpoints would lead nowhere from here`,
      blocking: true,
    });
    expect(fs.lstatSync(at('.claude/skills/nestjs-endpoints'), { throwIfNoEntry: false })).toBe(
      undefined,
    );
  });
});

describe('a skill the package does not have', () => {
  const REFACTOR = 'nestjs-endpoints-refactor';

  beforeEach(() => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  });

  test("removes 3.2.0's unedited copy in a folder chosen and in one not", () => {
    writeFiles(root(), {
      [`.claude/skills/${REFACTOR}/SKILL.md`]: legacyFile(REFACTOR),
      [`.agents/skills/${REFACTOR}/SKILL.md`]: legacyFile(REFACTOR),
    });
    expect(sync({ folders: ['.claude/skills'] })).toEqual([
      {
        kind: 'removed',
        path: `.claude/skills/${REFACTOR}`,
        why: 'written by nestjs-endpoints 3.2.0',
      },
      {
        kind: 'removed',
        path: `.agents/skills/${REFACTOR}`,
        why: 'written by nestjs-endpoints 3.2.0',
      },
      expect.objectContaining({ kind: 'linked', path: '.claude/skills/nestjs-endpoints' }),
    ]);
    expect(fs.readdirSync(at('.claude/skills'))).toEqual(['nestjs-endpoints']);
    expect(exists('.agents/skills')).toBe(false);
  });

  test('leaves a copy edited since, and reports it without failing', () => {
    writeFiles(root(), {
      [`.claude/skills/${REFACTOR}/SKILL.md`]: `${legacyFile(REFACTOR)}One line of my own.\n`,
    });
    expect(sync({ folders: ['.claude/skills'] })).toEqual([
      {
        kind: 'left',
        path: `.claude/skills/${REFACTOR}`,
        why: 'its SKILL.md was edited since nestjs-endpoints 3.2.0 wrote it',
        blocking: false,
      },
      expect.objectContaining({ kind: 'linked', path: '.claude/skills/nestjs-endpoints' }),
    ]);
    expect(read(`.claude/skills/${REFACTOR}/SKILL.md`)).toContain('One line of my own.');
  });

  test('removes a link of the package to it, whether it leads somewhere or nowhere', () => {
    // An older copy that still has the skill, and one that is gone.
    writeFiles(root(), {
      [`node_modules/nestjs-endpoints/agent-skills/${REFACTOR}/SKILL.md`]: 'an older copy\n',
    });
    fs.mkdirSync(at('.claude/skills'), { recursive: true });
    fs.mkdirSync(at('.agents/skills'), { recursive: true });
    fs.symlinkSync(`${HOISTED}/${REFACTOR}`, at(`.claude/skills/${REFACTOR}`), 'dir');
    fs.symlinkSync(
      `../../gone/node_modules/nestjs-endpoints/skills/${REFACTOR}`,
      at(`.agents/skills/${REFACTOR}`),
      'dir',
    );
    expect(read(`.claude/skills/${REFACTOR}/SKILL.md`)).toBe('an older copy\n');
    expect(sync({ folders: ['.claude/skills'] })).toEqual([
      { kind: 'removed', path: `.claude/skills/${REFACTOR}`, why: 'the package has no such skill' },
      { kind: 'removed', path: `.agents/skills/${REFACTOR}`, why: 'the package has no such skill' },
      expect.objectContaining({ kind: 'linked', path: '.claude/skills/nestjs-endpoints' }),
    ]);
    expect(fs.lstatSync(at(`.claude/skills/${REFACTOR}`), { throwIfNoEntry: false })).toBe(
      undefined,
    );
    expect(exists('.agents/skills')).toBe(false);
  });

  test("leaves a folder or a link of someone's own of its name, and says nothing of it", () => {
    writeFiles(root(), {
      [`.claude/skills/${REFACTOR}/SKILL.md`]: `---\nname: ${REFACTOR}\n---\n\nMine.\n`,
      [`.cursor/skills/${REFACTOR}/SKILL.md`]: 'mine\n',
    });
    fs.mkdirSync(at('.agents/skills'), { recursive: true });
    fs.symlinkSync('../../my-skills/refactor', at(`.agents/skills/${REFACTOR}`));
    expect(kinds(sync())).toEqual([
      'linked .claude/skills/nestjs-endpoints',
      'linked .agents/skills/nestjs-endpoints',
    ]);
    expect(read(`.claude/skills/${REFACTOR}/SKILL.md`)).toContain('Mine.');
    expect(read(`.cursor/skills/${REFACTOR}/SKILL.md`)).toBe('mine\n');
    expect(linkText(`.agents/skills/${REFACTOR}`)).toBe('../../my-skills/refactor');
  });
});

describe('what 3.2.0 wrote, with CRLF line endings', () => {
  const crlf = (text: string) => text.replaceAll('\n', '\r\n');

  beforeEach(() => {
    writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  });

  test('is recognized: unedited, removed or replaced', () => {
    writeFiles(root(), {
      '.claude/rules/nestjs-endpoints.md': crlf(legacyFile('rules')),
      '.claude/skills/nestjs-endpoints/SKILL.md': crlf(legacyFile('nestjs-endpoints')),
      '.cursor/skills/nestjs-endpoints/SKILL.md': crlf(legacyFile('nestjs-endpoints')),
    });
    expect(kinds(sync({ folders: ['.claude/skills'] }))).toEqual([
      'removed .claude/rules/nestjs-endpoints.md',
      'removed .cursor/skills/nestjs-endpoints',
      'linked .claude/skills/nestjs-endpoints',
    ]);
  });

  test('edited, each is reported, in a folder not chosen as well', () => {
    const own = 'One line of my own.\r\n';
    writeFiles(root(), {
      '.claude/rules/nestjs-endpoints.md': crlf(legacyFile('rules')) + own,
      '.agents/skills/nestjs-endpoints/SKILL.md': crlf(legacyFile('nestjs-endpoints')) + own,
      '.cursor/skills/nestjs-endpoints-refactor/SKILL.md':
        crlf(legacyFile('nestjs-endpoints-refactor')) + own,
    });
    expect(
      sync({ folders: ['.claude/skills'] })
        .filter((a) => a.kind === 'left')
        .map((a) => [a.path, a.kind === 'left' && a.blocking]),
    ).toEqual([
      ['.claude/rules/nestjs-endpoints.md', false],
      ['.agents/skills/nestjs-endpoints', false],
      ['.cursor/skills/nestjs-endpoints-refactor', false],
    ]);
  });
});

test('a filesystem error at one target is reported for it, and the others are still placed', () => {
  writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  writeFiles(root(), { '.claude/skills': 'a file\n' });
  const actions = sync();
  expect(actions).toEqual([
    {
      kind: 'left',
      path: '.claude/skills/nestjs-endpoints',
      why: expect.stringMatching(/^EEXIST/),
      blocking: true,
    },
    expect.objectContaining({ kind: 'linked', path: '.agents/skills/nestjs-endpoints' }),
  ]);
});
