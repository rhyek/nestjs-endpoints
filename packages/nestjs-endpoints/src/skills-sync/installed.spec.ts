import fs from 'node:fs';
import path from 'node:path';
import { installWithPnpm, tempFolderPerTest, writePackage } from '../../test/skills';
import { findInstalledCopies, pickSource, scanRepository } from './installed';

const root = tempFolderPerTest('ne-skills-installed-');
const at = (dir: string) => path.join(root(), dir);
const copy = (dir: string, version: string) => ({
  dir: at(path.join(dir, 'node_modules/nestjs-endpoints')),
  version,
});

test('finds the copy of a single app, at the root', () => {
  writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  expect(findInstalledCopies(root())).toEqual([copy('.', '3.3.0')]);
});

test('finds the copy hoisted to the root of a monorepo, and the source is it', () => {
  writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  fs.mkdirSync(at('apps/api/src'), { recursive: true });
  const copies = findInstalledCopies(root());
  expect(copies).toEqual([copy('.', '3.3.0')]);
  expect(pickSource(copies, root())).toEqual(copy('.', '3.3.0'));
});

test("keeps each pnpm copy by its path through the repository's folders, not the store's", () => {
  installWithPnpm(root(), at('apps/api'), '3.3.0');
  installWithPnpm(root(), at('apps/worker'), '3.3.0');
  const copies = findInstalledCopies(root());
  expect(copies).toEqual([copy('apps/api', '3.3.0'), copy('apps/worker', '3.3.0')]);
  expect(copies.map((c) => c.dir).join()).not.toContain('.pnpm');
});

test('with one version hoisted and another nested, the source is the hoisted one', () => {
  writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  writePackage(at('apps/api/node_modules/nestjs-endpoints'), '3.4.0');
  const copies = findInstalledCopies(root());
  expect(copies).toHaveLength(2);
  expect(pickSource(copies, root())).toEqual(copy('.', '3.3.0'));
});

test('with copies in services and none at the root, the source is the highest version', () => {
  writePackage(at('apps/a/node_modules/nestjs-endpoints'), '3.3.0');
  writePackage(at('apps/b/node_modules/nestjs-endpoints'), '3.10.0');
  writePackage(at('apps/c/node_modules/nestjs-endpoints'), '3.4.0');
  expect(pickSource(findInstalledCopies(root()), root())).toEqual(copy('apps/b', '3.10.0'));
});

test('of copies as near and of one version, the source is the path that sorts first', () => {
  writePackage(at('apps/b/node_modules/nestjs-endpoints'), '3.3.0');
  writePackage(at('apps/a/node_modules/nestjs-endpoints'), '3.3.0');
  expect(pickSource(findInstalledCopies(root()), root())).toEqual(copy('apps/a', '3.3.0'));
});

test('skips a copy with no skills, dot folders, linked folders, and what is over 6 deep', () => {
  // A copy with no `agent-skills` folder.
  fs.mkdirSync(at('node_modules/nestjs-endpoints'), { recursive: true });
  writePackage(at('.hidden/node_modules/nestjs-endpoints'), '3.3.0');
  writePackage(at('1/2/3/4/5/6/7/node_modules/nestjs-endpoints'), '3.3.0');
  writePackage(at('1/2/3/4/5/6/node_modules/nestjs-endpoints'), '3.3.0');
  writePackage(at('elsewhere/node_modules/nestjs-endpoints'), '3.3.0');
  fs.symlinkSync('elsewhere', at('linked'), 'dir');
  expect(findInstalledCopies(root())).toEqual([
    copy('1/2/3/4/5/6', '3.3.0'),
    copy('elsewhere', '3.3.0'),
  ]);
});

test('finds no source where nothing is installed', () => {
  expect(pickSource(findInstalledCopies(root()), root())).toBeUndefined();
});

test('finds the copies that predate the skills apart from the others', () => {
  writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  fs.mkdirSync(at('apps/old/node_modules/nestjs-endpoints'), { recursive: true });
  const scan = scanRepository(root());
  expect(scan.copies).toEqual([copy('.', '3.3.0')]);
  expect(scan.withoutSkills).toEqual([copy('apps/old', '0.0.0')]);
});

test('finds each folder below the root with a .git folder and a copy inside it, at any depth', () => {
  fs.mkdirSync(at('apps/api/.git'), { recursive: true });
  writePackage(at('apps/api/services/x/node_modules/nestjs-endpoints'), '3.3.0');
  // No copy inside: no concern.
  fs.mkdirSync(at('tools/other/.git'), { recursive: true });
  // A .git file, a worktree's or a submodule's, is no repository of its own.
  fs.mkdirSync(at('libs/y'), { recursive: true });
  fs.writeFileSync(at('libs/y/.git'), 'gitdir: ../../.git/modules/y\n');
  writePackage(at('libs/y/node_modules/nestjs-endpoints'), '3.3.0');
  // The root's own .git is the repository's.
  fs.mkdirSync(at('.git'));
  writePackage(at('node_modules/nestjs-endpoints'), '3.3.0');
  expect(scanRepository(root()).nestedGit).toEqual([at('apps/api')]);
});
