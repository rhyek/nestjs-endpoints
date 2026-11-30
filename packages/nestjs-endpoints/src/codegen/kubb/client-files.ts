import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Storage } from '@kubb/core';

/**
 * A client is a set of files that a dev server watches as they change, and that a build changes
 * one by one. What it reads in between must be a client that works: each file whole, every module
 * the wrapper imports there before the wrapper, and a file the wrapper it replaces imports there
 * until that wrapper is replaced. A build makes the whole client first, in memory, and
 * `writeClient` puts it on disk in that order.
 */

/**
 * How long the wrapper waits, once modules it imports were replaced, for a watcher of the folder
 * to have reported them: longer than the 100 ms chokidar takes to tell a file renamed over
 * another from one removed.
 */
export const WATCHER_SETTLE_MS = 200;

/** A client a build made, to be written. Every path is absolute. */
export type BuiltClient = {
  /** The generated folder. */
  outDir: string;
  /** The wrapper, beside the folder. */
  outputFile: string;
  /** The source of the wrapper. */
  wrapper: string;
  /** The source of each module of the folder, by its path. */
  modules: ReadonlyMap<string, string>;
  /**
   * Modules that are the user's once they are there, as the module `customOptions` names: each
   * is written only when it is missing, and never removed.
   */
  userFiles?: readonly string[];
  /** Modules a plugin makes that the client doesn't import: never written. */
  unused?: readonly string[];
  /**
   * Whether a folder, a path from the generated folder, is one of its layout's, kept even when a
   * build leaves it empty: a dev server that watches a folder deleted and made again can lose
   * track of it, and keep serving the modules it held, as Linux's inotify does.
   */
  isLayoutFolder: (folder: string) => boolean;
};

/**
 * The modules a build wrote to `storage`, by their paths: those of the generated folder,
 * `outDir`, and the user's modules wherever they are (`userFiles`). Each is as Kubb's own disk
 * storage writes a module: trimmed, with a newline at its end. A module that holds nothing is an
 * empty module, `export {};`, so that one that imports it still finds it.
 */
export async function builtModules(
  storage: Storage,
  outDir: string,
  userFiles: readonly string[],
): Promise<Map<string, string>> {
  const folder = path.resolve(outDir) + path.sep;
  const users = new Set(userFiles.map((file) => path.resolve(file)));
  const modules = new Map<string, string>();
  for (const key of await storage.readKeys()) {
    const file = path.resolve(key);
    // The client's own modules: those of its folder, and the user's that the plugin scaffolded.
    if (file.startsWith(folder) || users.has(file)) {
      const source = ((await storage.readItem(key)) ?? '').trim();
      modules.set(file, `${source || 'export {};'}\n`);
    }
  }
  return modules;
}

/**
 * Writes `client`: each module that is new, whole, and the user's modules that are missing;
 * then each that changed; then the wrapper, if it changed; then removes what earlier builds left
 * in the folder. A file that stays the same is not written, so whatever watches it is not told
 * it changed.
 */
export async function writeClient(client: BuiltClient): Promise<void> {
  const { outDir, outputFile, wrapper, modules, isLayoutFolder } = client;
  const userFiles = new Set(client.userFiles);
  const unused = new Set(client.unused);
  const kept = [...modules.keys()].filter((file) => !unused.has(file));
  const current = new Map(
    await Promise.all(
      kept.map(
        async (file) => [file, await fs.readFile(file, 'utf8').catch(() => undefined)] as const,
      ),
    ),
  );
  const changed = kept.filter((file) =>
    userFiles.has(file) ? current.get(file) === undefined : current.get(file) !== modules.get(file),
  );
  // The modules that are new first: a module the wrapper on disk imports already may change to
  // import one of them.
  const added = changed.filter((file) => current.get(file) === undefined);
  const replaced = changed.filter((file) => current.get(file) !== undefined);
  for (const files of [added, replaced]) {
    await Promise.all(files.map((file) => writeWhole(file, modules.get(file)!)));
  }
  if ((await fs.readFile(outputFile, 'utf8').catch(() => undefined)) !== wrapper) {
    // A dev server reads a module it has not served yet from disk as the wrapper imports it, but
    // serves one it has until its watcher reports the change. Its watcher reports a file
    // replaced by a rename once it has made sure the file is back (chokidar, in Vite, waits up
    // to 100 ms to tell a change from a removal): the wrapper changes only after that.
    if (replaced.length) {
      await sleep(WATCHER_SETTLE_MS);
    }
    await writeWhole(outputFile, wrapper);
  }
  await removeOthers(outDir, new Set([...kept, ...userFiles]), isLayoutFolder);
}

/**
 * Writes `content` at `file` whole: to a file beside it, then renamed over it. A reader sees what
 * the file held before or what it holds after, never a file still being written.
 */
async function writeWhole(file: string, content: string): Promise<void> {
  const folder = path.dirname(file);
  await fs.mkdir(folder, { recursive: true });
  const written = path.join(folder, `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(written, content);
    await fs.rename(written, file);
  } catch (error) {
    await fs.rm(written, { force: true });
    throw error;
  }
}

/**
 * Removes the files under `directory` that are not among `kept`: what earlier builds left. Then
 * the folders that leaves empty, but for the layout's own.
 */
async function removeOthers(
  directory: string,
  kept: ReadonlySet<string>,
  isLayoutFolder: (folder: string) => boolean,
): Promise<void> {
  // A folder the build wrote nothing in may not be there.
  const entries = await fs
    .readdir(directory, { recursive: true, withFileTypes: true })
    .catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    });
  await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => path.resolve(entry.parentPath, entry.name))
      .filter((file) => !kept.has(file))
      .map((file) => fs.rm(file, { force: true })),
  );
  // The deepest first, so a folder whose only entries were empty folders goes too.
  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.resolve(entry.parentPath, entry.name))
    .filter((folder) => !isLayoutFolder(path.relative(directory, folder)))
    .sort((a, b) => b.split(path.sep).length - a.split(path.sep).length);
  for (const folder of folders) {
    if ((await fs.readdir(folder)).length === 0) {
      await fs.rmdir(folder);
    }
  }
}
