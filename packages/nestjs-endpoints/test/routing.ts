// What the router specs share: the folder of their fixtures, router trees they write, and an app
// made of routers.

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { NestFactory } from '@nestjs/core';
import { routerFileRegex } from '../src/routing-files';
import { options } from './probe';

/** The folder of the routing fixtures. */
export const fixtures = path.resolve(import.meta.dirname, 'fixtures/routing');

/** Where `tree()` writes: a folder of the package, so its files resolve its dependencies. */
const trees = path.resolve(import.meta.dirname, '.trees');

/** Options as a spec writes them for a file of a tree: any value, with `this` in a method. */
type Options = Record<string, any>;

/**
 * A file `tree()` writes from what a spec gives it: a router file that default-exports
 * `router(options)` or `<router>.subrouter(options)`, or an endpoint file that default-exports
 * `<router>.query(options)` or `<router>.mutation(options)`. `<router>` is the router file `of`
 * names, a path in the tree, or else the nearest router file the tree has: in the file's own
 * folder or above for an endpoint, above it for a subrouter.
 */
export type TreeFile =
  | string
  | { router: Options }
  | { subrouter: Options; of?: string }
  | { query: Options; of?: string }
  | { mutation: Options; of?: string };

/** A router tree a spec wrote to disk: its folder, and its files by their path in it. */
export type Tree = {
  dir: string;
  /** The absolute path of one of its files. */
  path(rel: string): string;
  /**
   * Imports one of its files, as a router or an app would. A router is read off the module, as
   * `(await t.load('router.ts')).default`: a promise that resolves to it would load it instead.
   */
  load<T = Record<string, any>>(rel: string): Promise<T>;
  /** The endpoint an endpoint file of the tree default-exports. */
  endpoint(rel: string): Promise<Type>;
};

/** The specifier that imports `target` from a file in `dir`: relative, POSIX, with its extension. */
function specifier(dir: string, target: string): string {
  const relative = path.relative(dir, target).split(path.sep).join('/');
  return relative.startsWith('.') ? relative : `./${relative}`;
}

/** The router file nearest `rel` among `files`: in its folder, or above it only. */
function nearestRouter(rel: string, files: string[], above: boolean): string {
  let dir = path.posix.dirname(rel);
  for (let first = true; ; first = false) {
    const found =
      first && above
        ? undefined
        : files.find(
            (file) =>
              file !== rel &&
              path.posix.dirname(file) === dir &&
              routerFileRegex.test(path.posix.basename(file)),
          );
    if (found) {
      return found;
    }
    if (dir === '.') {
      throw new Error(`tree(): ${rel} has no router file above it to be built with`);
    }
    dir = path.posix.dirname(dir);
  }
}

/** The contents of a file a spec gave as what it builds, with the key of its options. */
function written(rel: string, file: Exclude<TreeFile, string>, files: string[], key: string) {
  const given = `options.get(${JSON.stringify(key)})`;
  const header = "import { options } from '$probe';\n";
  if ('router' in file) {
    return `${header}import { router } from '$lib';\n\nexport default router(${given});\n`;
  }
  const [kind, builder] =
    'subrouter' in file
      ? ['subrouter', file.of ?? nearestRouter(rel, files, true)]
      : 'query' in file
        ? ['query', file.of ?? nearestRouter(rel, files, false)]
        : ['mutation', file.of ?? nearestRouter(rel, files, false)];
  const from = specifier(path.posix.dirname(rel), builder);
  return `${header}import router from '${from}';\n\nexport default router.${kind}(${given});\n`;
}

/**
 * Writes `files` (each a path in the tree and its contents, or what it builds) to a folder of
 * their own, and returns the tree. In a file given as a string, `$lib` is the specifier of the
 * package's `src/index.ts`, `$probe` that of `test/probe.ts`, and `$test` that of the `test`
 * folder, from the file's folder.
 *
 * Trees stay on disk (`test/.trees`, which git ignores) for an hour after a run, so a failing one
 * can be read.
 */
export async function tree(files: Record<string, TreeFile>): Promise<Tree> {
  const dir = path.join(trees, randomUUID());
  const lib = path.resolve(import.meta.dirname, '../src/index.ts');
  const probe = path.resolve(import.meta.dirname, 'probe.ts');
  const paths = Object.keys(files);
  for (const [rel, given] of Object.entries(files)) {
    const file = path.join(dir, rel);
    const from = path.dirname(file);
    let contents: string;
    if (typeof given === 'string') {
      contents = given;
    } else {
      options.set(file, Object.values(given)[0]);
      contents = written(rel, given, paths, file);
    }
    await fs.mkdir(from, { recursive: true });
    await fs.writeFile(
      file,
      contents
        .replaceAll('$lib', specifier(from, lib))
        .replaceAll('$probe', specifier(from, probe))
        .replaceAll('$test', specifier(from, import.meta.dirname)),
    );
  }
  const load = async (rel: string) => import(pathToFileURL(path.join(dir, rel)).href);
  return {
    dir,
    path: (rel) => path.join(dir, rel),
    load,
    endpoint: async (rel) => (await load(rel)).default,
  };
}

/** Starts an app made of `imports`, short of listening. */
export async function start(...imports: (Type | DynamicModule | Promise<DynamicModule>)[]) {
  @Module({ imports })
  class AppModule {}
  return NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
}

/** The path of an endpoint: the one NestJS serves its controller under. */
export const pathOf = (cls: Type) => Reflect.getMetadata(PATH_METADATA, cls) as string;

/** The names of the guards NestJS runs for an endpoint, from its class: its routers' first. */
export const guardsOf = (cls: Type) =>
  ((Reflect.getMetadata(GUARDS_METADATA, cls) as { name: string }[] | undefined) ?? []).map(
    (guard) => guard.name,
  );

/** The paths of the endpoints of a router's module, sorted. */
export const pathsOf = (module: DynamicModule) => (module.controllers ?? []).map(pathOf).sort();

/** The routers nested under a router: those of its imports that have endpoints. */
export const nestedIn = (module: DynamicModule) =>
  (module.imports as DynamicModule[]).filter((imported) => imported.controllers);
