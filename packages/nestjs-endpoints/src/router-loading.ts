// What a router loads as it runs: the endpoint and router files it finds in its folder.

import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { DynamicModule, Type } from '@nestjs/common';
import { descriptorOf } from './descriptors';
import { isEndpoint, setupOf } from './endpoint-setups';
import { failure } from './failure';
import { fixLines } from './import-suggestion';
import { logger } from './logger';
import { handleOf, isRouter, type Listed } from './router-handle';
import { loadingRouter, type RouterPlace } from './router-layout';
import { findRouterFiles, isSameModule, shownSource } from './routing-files';

/**
 * Vitest runs an installed package in plain Node unless the project inlines
 * it, and this package's `import()` of an endpoint file would then skip Vite:
 * a TypeScript file the app's own imports cannot find, or a second copy of
 * every class it imports.
 *
 * Two facts tell that case. Vite gives the modules it processes an
 * `import.meta.env`, and Node gives none. And a Vitest worker has both the
 * `VITEST` variable and Vitest's worker state; a process a test started (an
 * app run with `nest start` from a spec) inherits the variable but has no
 * worker state, and is left alone.
 */
function assertVitestProcessesThisPackage(): void {
  const inVitestWorker = Boolean(process.env.VITEST) && '__vitest_worker__' in globalThis;
  if (inVitestWorker && (import.meta as { env?: unknown }).env === undefined) {
    throw failure(
      'Vitest must process this package to load endpoint files. ' +
        'Add it to "server.deps.inline" in your Vitest config:\n\n' +
        "  test: { server: { deps: { inline: ['nestjs-endpoints'] } } }",
    );
  }
}

/**
 * The error that tells `error`, which a file the router of `routerFile` found threw as it was
 * imported, with what holds if what it read is a router: when it has a form reading a router
 * that wasn't there yet takes; none for any other error. A file's own bug can take those forms
 * too, so the error leads with its own.
 *
 * - A binding read before its module is evaluated: Node's ES modules, in an import cycle.
 * - A router's `query`, `mutation` or `subrouter` read off `undefined`: Vitest's module runner,
 *   or code compiled to CommonJS by a test runner, in an import cycle, or for a name a router
 *   file doesn't export. Only where it was read off a name imported from a router file.
 */
function ifItReadARouter(file: string, routerFile: string, error: unknown): Error | undefined {
  const form =
    (error instanceof ReferenceError && error.message.includes('before initialization')) ||
    (error instanceof TypeError &&
      /^Cannot read properties of undefined \(reading '(query|mutation|subrouter)'\)/.test(
        error.message,
      ) &&
      readOffARouter(error));
  if (!form) {
    return undefined;
  }
  return failure(
    `${shownSource(file)}, found by ${shownSource(routerFile)}, threw as it ` +
      `was imported: ${error.message}. If what it read is a router: a router file imports ` +
      'nothing that imports its own endpoints or subrouters (an import cycle), and a router ' +
      'file default-exports its router, which the files built with it import as their default.',
    { cause: error },
  );
}

/**
 * Whether `error`, a property read off `undefined`, was read off a router: where its stack says
 * it was read, the file reads it off a name it imports from a router file, as `router.query`, or
 * `router_1.default.query` in code compiled to CommonJS.
 */
function readOffARouter(error: Error): boolean {
  const frame = error.stack
    ?.split('\n')
    .slice(1)
    .map((line) => /^\s*at (?:.* \()?(.+?):(\d+):(\d+)\)?$/.exec(line))
    .find(Boolean);
  if (!frame) {
    return false;
  }
  const [, location, line, column] = frame;
  let source: string;
  try {
    source = fs.readFileSync(
      location!.startsWith('file:') ? fileURLToPath(location!) : location!,
      'utf8',
    );
  } catch {
    return false;
  }
  // The property's name starts at the column: what is before it is the value it was read off.
  const before = (source.split('\n')[Number(line) - 1] ?? '').slice(0, Number(column) - 1);
  const readOff = /([A-Za-z_$][\w$]*)\s*(?:\.\s*[A-Za-z_$][\w$]*\s*)?\.\s*$/.exec(before)?.[1];
  return readOff !== undefined && routerImports(source).has(readOff);
}

/** The names a module's source imports from a router file, as ES imports or CommonJS requires. */
function routerImports(source: string): Set<string> {
  const isRouterFile = (specifier: string) => /(^|\/)router(\.[cm]?[jt]s)?(\?.*)?$/.test(specifier);
  const names = new Set<string>();
  const imports =
    /import\s+(?:type\s+)?([A-Za-z_$][\w$]*)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s*['"]([^'"]+)['"]/g;
  for (const [, binding, named, specifier] of source.matchAll(imports)) {
    if (!isRouterFile(specifier!)) {
      continue;
    }
    if (binding) {
      names.add(binding);
    }
    for (const entry of (named ?? '').split(',')) {
      const name = entry
        .trim()
        .split(/\s+as\s+/)
        .at(-1)
        ?.replace(/^type\s+/, '');
      if (name) {
        names.add(name);
      }
    }
  }
  const requires =
    /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:[\w$]+\()?\s*require\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const [, binding, specifier] of source.matchAll(requires)) {
    if (isRouterFile(specifier!)) {
      names.add(binding!);
    }
  }
  return names;
}

/**
 * What an endpoint or router file the router of `routerFile` found exports. An error the file
 * throws is its own, told with what holds for routers when it may have read one. A router file
 * is imported to see whether it exports a router, and may be any file of that name, so another
 * error it throws says why the router loaded it.
 */
async function importFound(
  file: string,
  routerFile: string,
  kind: 'endpoint' | 'router',
): Promise<Record<string, unknown>> {
  // Its own error, which no file caused.
  assertVitestProcessesThisPackage();
  try {
    return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  } catch (error) {
    const read = ifItReadARouter(file, routerFile, error);
    if (read || kind === 'endpoint') {
      throw read ?? error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw failure(
      `${shownSource(routerFile)} loaded ${shownSource(file)}, which has the name of a router file, to see ` +
        `whether it is one, and it threw: ${message}`,
      { cause: error },
    );
  }
}

/**
 * The router a router file in the folder of `routerFile` exports, which must be a subrouter of
 * that router: one made with another router's `subrouter()`, or with `router()`, fails with the
 * lines that make it one.
 */
function ownedRouter(file: string, exports: Record<string, unknown>, routerFile: string) {
  const found = exports.default;
  const parent = isRouter(found) ? handleOf(found).parent : undefined;
  if (isRouter(found) && parent && isSameModule(parent, routerFile)) {
    return found;
  }
  const fix = fixLines('subrouter', file, routerFile);
  if (!isRouter(found)) {
    throw failure(
      `${shownSource(file)} exports a router by name, in the folder of ` +
        `${shownSource(routerFile)}. A router file default-exports its router, a subrouter of the ` +
        `router of the folder above:\n\n${fix}`,
    );
  }
  throw failure(
    parent
      ? `${shownSource(file)} is a subrouter of ${shownSource(parent)} but is in the ` +
          `folder of ${shownSource(routerFile)}. Make it with the subrouter() of the router of its ` +
          `folder:\n\n${fix}`
      : `${shownSource(file)} is made with router() but is in the folder of ` +
          `${shownSource(routerFile)}. A router inside another router's folder is its ` +
          `subrouter:\n\n${fix}\n\nA router a module imports goes outside the folders of the ` +
          "app's routers.",
  );
}

/**
 * The endpoints the router at `place` serves itself, each set up once there, and the modules of
 * the routers nested under it, which it runs: those its folder has, then those its
 * `externalRouters` lists, `listed`. Run inside its place, as the endpoints it imports read it.
 */
export async function loadRouter(
  place: RouterPlace,
  listed: readonly Listed[],
): Promise<{ endpoints: Type[]; nestedModules: DynamicModule[]; found: boolean }> {
  const { routerFile } = place;
  const { endpoints, nestedModules, found } = await loadingRouter.run(place, async () => {
    // A file with a router file's name is one when it exports a router: that is known once it
    // is imported.
    const { endpointFiles, nestedRouters } = await findRouterFiles(routerFile, async (file) => {
      const exports = await importFound(file, routerFile, 'router');
      return Object.values(exports).some(isRouter) ? exports : undefined;
    });
    // Each, whether or not something imported it before: one another router's endpoint
    // imports was evaluated then, and waits for this router to set it up.
    const endpoints: Type[] = [];
    for (const file of endpointFiles) {
      // A file with an endpoint file's name that default-exports no endpoint serves nothing.
      const endpoint: unknown = await (await importFound(file, routerFile, 'endpoint')).default;
      if (isEndpoint(endpoint)) {
        endpoints.push(endpoint);
      } else {
        logger.warn(`${shownSource(file)} default-exports no endpoint, so it serves nothing.`);
      }
    }
    const nestedModules: DynamicModule[] = [];
    for (const [file, exports] of nestedRouters) {
      const nested = ownedRouter(file, exports, routerFile);
      // Awaiting the router runs it.
      nestedModules.push(await nested);
    }
    // Those its `externalRouters` lists, placed under it before each runs.
    for (const { router, handle, listing } of listed) {
      handle.placedUnder(place, listing);
      nestedModules.push(await router);
    }
    const found = endpointFiles.size + nestedRouters.size + listed.length > 0;
    return { endpoints, nestedModules, found };
  });
  // Each endpoint is set up here, under this router: one defined while a router loaded waited
  // for it, and one defined before, outside any router, is set up again.
  const ownEndpoints = [...new Set(endpoints)];
  const { order: _order, ...endpointPlace } = place;
  for (const endpoint of ownEndpoints) {
    setupOf(endpoint)!(endpointPlace);
  }
  return {
    endpoints: ownEndpoints.filter((e) => descriptorOf(e) !== undefined),
    nestedModules,
    found,
  };
}
