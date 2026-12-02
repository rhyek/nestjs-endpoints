import fs from 'node:fs';
import path from 'node:path';
import { tempFolderPerTest, writeFiles } from '../../test/skills';
import { findRoot, findRootCandidates, nestedGitFolders, pickRoot } from './root';

const home = tempFolderPerTest('ne-skills-root-');
const at = (dir: string) => path.join(home(), dir);
const gitFolder = (dir: string) => fs.mkdirSync(path.join(at(dir), '.git'), { recursive: true });
const pkg = (dir: string, extra: object = {}) =>
  writeFiles(at(dir), { 'package.json': JSON.stringify({ name: path.basename(dir), ...extra }) });

test('a single app is its own root', () => {
  pkg('app');
  gitFolder('app');
  fs.mkdirSync(at('app/src'));
  expect(findRoot(at('app'), home())).toEqual({ root: at('app'), candidates: [at('app')] });
  expect(findRoot(at('app/src'), home()).root).toBe(at('app'));
});

test("a monorepo's root wins over the .git `nest new` left in an app", () => {
  pkg('repo', { workspaces: ['apps/*'] });
  gitFolder('repo');
  pkg('repo/apps/api');
  gitFolder('repo/apps/api');
  const { root, candidates } = findRoot(at('repo/apps/api'), home());
  expect(candidates).toEqual([at('repo/apps/api'), at('repo')]);
  expect(root).toBe(at('repo'));
});

test("a pnpm workspace's root, with no .git, wins over an app's .git", () => {
  writeFiles(at('repo'), { 'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n" });
  pkg('repo/apps/api');
  gitFolder('repo/apps/api');
  expect(findRoot(at('repo/apps/api'), home()).root).toBe(at('repo'));
});

test('a package.json with workspaces is a candidate, with no .git anywhere', () => {
  pkg('repo', { workspaces: ['apps/*'] });
  pkg('repo/apps/api');
  expect(findRootCandidates(at('repo/apps/api'), home())).toEqual([at('repo')]);
  expect(findRoot(at('repo/apps/api'), home()).root).toBe(at('repo'));
});

test('a bare git folder that holds projects does not win over the project its own .git', () => {
  gitFolder('code');
  pkg('code/project');
  gitFolder('code/project');
  const { root, candidates } = findRoot(at('code/project'), home());
  expect(candidates).toEqual([at('code/project'), at('code')]);
  expect(root).toBe(at('code/project'));
});

test('a linked worktree inside the main checkout is its own root, and the walk stops there', () => {
  pkg('main');
  gitFolder('main/.git/worktrees/x');
  pkg('main/.claude/worktrees/x');
  writeFiles(at('main/.claude/worktrees/x'), {
    '.git': `gitdir: ${at('main/.git/worktrees/x')}\n`,
  });
  fs.mkdirSync(at('main/.claude/worktrees/x/src'));
  expect(findRoot(at('main/.claude/worktrees/x/src'), home())).toEqual({
    root: at('main/.claude/worktrees/x'),
    candidates: [at('main/.claude/worktrees/x')],
  });
});

test("a submodule's .git file is an ordinary candidate: the walk goes on above it", () => {
  pkg('repo');
  gitFolder('repo');
  pkg('repo/libs/x');
  writeFiles(at('repo/libs/x'), { '.git': 'gitdir: ../../.git/modules/x\n' });
  const { root, candidates } = findRoot(at('repo/libs/x'), home());
  expect(candidates).toEqual([at('repo/libs/x'), at('repo')]);
  expect(root).toBe(at('repo'));
});

test("a submodule's .git file inside a worktree names no worktree of its own", () => {
  pkg('wt');
  writeFiles(at('wt'), { '.git': `gitdir: ${at('main/.git/worktrees/wt')}\n` });
  pkg('wt/libs/y');
  writeFiles(at('wt/libs/y'), { '.git': `gitdir: ${at('main/.git/worktrees/wt/modules/y')}\n` });
  const { root, candidates } = findRoot(at('wt/libs/y'), home());
  expect(candidates).toEqual([at('wt/libs/y'), at('wt')]);
  expect(root).toBe(at('wt'));
});

test('the home directory is never a candidate, and the walk does not go above it', () => {
  // The spec's folder stands for the home directory.
  pkg('.');
  gitFolder('.');
  fs.mkdirSync(at('project/src'), { recursive: true });
  expect(findRootCandidates(at('project/src'), home())).toEqual([]);
});

test('with no candidate, the root is the nearest folder with a package.json', () => {
  pkg('app');
  fs.mkdirSync(at('app/src/deep'), { recursive: true });
  expect(findRoot(at('app/src/deep'), home())).toEqual({ root: at('app'), candidates: [] });
});

test('with no candidate and no package.json, there is no root', () => {
  fs.mkdirSync(at('loose/files'), { recursive: true });
  expect(findRoot(at('loose/files'), home())).toEqual({ root: undefined, candidates: [] });
});

test('pickRoot takes the innermost candidate when no outer one has a package.json', () => {
  gitFolder('a');
  gitFolder('a/b');
  expect(pickRoot([at('a/b'), at('a')])).toBe(at('a/b'));
});

test('names the candidates inside the root with a .git folder of their own, not a .git file', () => {
  pkg('repo', { workspaces: ['apps/*', 'libs/*'] });
  gitFolder('repo');
  pkg('repo/apps/api');
  gitFolder('repo/apps/api');
  pkg('repo/libs/x');
  writeFiles(at('repo/libs/x'), { '.git': 'gitdir: ../../.git/modules/x\n' });
  const api = findRoot(at('repo/apps/api'), home());
  expect(nestedGitFolders(api.candidates, api.root!)).toEqual([at('repo/apps/api')]);
  const lib = findRoot(at('repo/libs/x'), home());
  expect(nestedGitFolders(lib.candidates, lib.root!)).toEqual([]);
  expect(nestedGitFolders([at('repo')], at('repo'))).toEqual([]);
});
