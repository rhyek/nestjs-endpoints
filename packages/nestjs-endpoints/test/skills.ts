// What the specs of `nestjs-endpoints skills sync` share: a temporary folder to lay a repository
// out in, an installed copy of the package as a package manager leaves one, and the files the
// package's 3.2.0 wrote.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SKILLS } from '../src/skills-sync/layout';
import type { LegacySkillName } from '../src/skills-sync/legacy';

/**
 * A new temporary folder, by its real path, removed after the spec's tests. Specs lay their
 * repositories out under it and pass it as the home directory, so the walk up from a repository
 * never leaves it.
 */
export function tempFolderPerTest(prefix: string): () => string {
  let dir: string | undefined;
  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  });
  afterEach(() => {
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  return () => dir!;
}

/** Writes each of `files`, by its path under `dir`, with the folders it is in. */
export function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
}

/**
 * Lays out the package at `dir` as an install leaves it: its `package.json` with `version`, and
 * its skills, each a `SKILL.md` that names the version, `nestjs-endpoints`'s with `docs/llms.txt`.
 */
export function writePackage(dir: string, version: string): void {
  writeFiles(dir, {
    'package.json': JSON.stringify({ name: 'nestjs-endpoints', version }),
    ...Object.fromEntries(
      SKILLS.map((name) => [
        `agent-skills/${name}/SKILL.md`,
        `---\nname: ${name}\n---\n\n${name} ${version}\n`,
      ]),
    ),
    'agent-skills/nestjs-endpoints/docs/llms.txt': `# nestjs-endpoints ${version}\n`,
  });
}

/**
 * Installs the package in `dir` as pnpm does: `node_modules/nestjs-endpoints` is a link into
 * the store under `storeRoot`'s `node_modules/.pnpm`, in a folder named for the version.
 * Returns the store folder.
 */
export function installWithPnpm(storeRoot: string, dir: string, version: string): string {
  const store = path.join(
    storeRoot,
    'node_modules/.pnpm',
    `nestjs-endpoints@${version}`,
    'node_modules/nestjs-endpoints',
  );
  if (!fs.existsSync(store)) {
    writePackage(store, version);
  }
  const link = path.join(dir, 'node_modules/nestjs-endpoints');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.rmSync(link, { force: true });
  fs.symlinkSync(path.relative(path.dirname(link), store), link, 'dir');
  return store;
}

const fixtures = path.resolve(import.meta.dirname, 'fixtures/legacy');

/**
 * A file as nestjs-endpoints 3.2.0 wrote it, unedited: its rules file, or a skill's `SKILL.md`.
 * Rendered by 3.2.0's own code, and kept byte for byte.
 */
export function legacyFile(kind: 'rules' | LegacySkillName): string {
  return fs.readFileSync(
    path.join(fixtures, kind === 'rules' ? 'rules.txt' : `${kind}.skill.txt`),
    'utf8',
  );
}
