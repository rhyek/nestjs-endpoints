import fs from 'node:fs/promises';
import path from 'node:path';
import { adapterOas } from '@kubb/adapter-oas';
import { createKubb, createStorage, fsStorage, type UserConfig } from '@kubb/core';
import { addTemplate, ast, defineExtension, defineTemplate, injectFile } from '@kubb/kit';
import { parserTs, parserTsx } from '@kubb/parser-ts';
import { pluginAxios } from '@kubb/plugin-axios';
import { pluginFetch } from '@kubb/plugin-fetch';
import { pluginReactQuery } from '@kubb/plugin-react-query';
import { pluginTs } from '@kubb/plugin-ts';
import type { EndpointDescriptor } from '../../descriptors';
import type { EndpointKind } from '../../endpoint-fn';
import { stripExtension } from '../../routing-files';
import type { SharedSchemas } from '../../shared-schemas';
import type { OpenApiDocument } from '../document';
import { hashHeader } from '../hash';
import { hookName } from './buckets';
import { reactQueryKinds } from './operation-kind';
import { queryKeyWithHeaders } from './query-key';
import { buildSchemasModuleSource, collectRequestSchemas } from './request-schemas';
import {
  componentAliases,
  operationTypeNames,
  printedTypes,
  type OperationTypeNames,
} from './type-names';
import { buildWrapperSource, type ReactLayer, type Transport, type TreeImports } from './wrapper';
import { writeAtomically, writeWrapper } from './wrapper-file';

/**
 * Options forwarded to `@kubb/plugin-react-query` (the public `options` field on
 * a react-query client). nestjs-endpoints manages, and omits: `client` (the hooks
 * call the operations `@kubb/plugin-fetch` writes), `hooks` (the wrapper binds the `use*` hooks, so
 * they are always generated), and `output` and `group` (where the wrapper
 * imports the hooks from).
 */
export type ReactQueryPluginOptions = OmitEach<
  NonNullable<Parameters<typeof pluginReactQuery>[0]>,
  'client' | 'hooks' | 'output' | 'group'
>;

/** `Omit` applied to each member of a union (the plugin options are one). */
type OmitEach<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

// Each Kubb plugin writes a module per kind of operation, `queries.ts` and `mutations.ts` in a
// folder of its own, not a file per operation or schema: a client is a handful of files, and a
// contract change is a diff in the modules it touches. The modules of each kind import Kubb's
// runtime through a module of that kind (`query-client.ts`, `mutation-client.ts`), which types
// what their calls take: a query's `retry` without `methods`, and no `retry` for a mutation.
const TYPES_FILE = 'types.ts';
const CLIENTS_DIR = 'clients';
const HOOKS_DIR = 'hooks';
// Kubb's runtime, and whatever folders it writes inside it.
const RUNTIME_DIR = '.kubb';
const KIND_MODULES: Record<EndpointKind, string> = { query: 'queries', mutation: 'mutations' };
const KIND_RUNTIMES: Record<EndpointKind, string> = {
  query: 'query-client',
  mutation: 'mutation-client',
};

/** Each operation's kind, by its `operationId`, and the kinds the client has operations of. */
type KindPlan = { of: ReadonlyMap<string, EndpointKind>; kinds: ReadonlySet<EndpointKind> };

/** The plan of the kinds of `descriptors`: each operation's is its builder's. */
function kindPlan(descriptors: readonly EndpointDescriptor[]): KindPlan {
  const of = new Map(descriptors.map((d) => [d.operationId, d.kind]));
  return { of, kinds: new Set(of.values()) };
}

/** Where a wrapper at `outputFile` imports each module of its generated folder from. */
function treeImports(outputFile: string, transport: Transport): TreeImports {
  const dir = `./${path.basename(stripExtension(outputFile))}`;
  const byKind = (folder: string) => ({
    query: `${dir}/${folder}/${KIND_MODULES.query}`,
    mutation: `${dir}/${folder}/${KIND_MODULES.mutation}`,
  });
  return {
    clients: byKind(CLIENTS_DIR),
    hooks: byKind(HOOKS_DIR),
    types: `${dir}/types`,
    runtime: `${dir}/${RUNTIME_DIR}/client`,
    kindRuntimes: {
      query: `${dir}/${KIND_RUNTIMES.query}`,
      mutation: `${dir}/${KIND_RUNTIMES.mutation}`,
    },
    transport: `${dir}/transport`,
    transportRuntime: `${dir}/${transport}-runtime`,
    binding: `${dir}/binding`,
    schemas: `${dir}/schemas`,
    context: `${dir}/context`,
  };
}

/**
 * The options that write a client plugin's request functions into the module of their kind, each
 * importing Kubb's runtime through the runtime module of that kind.
 */
function clientsByKind(
  plan: KindPlan,
): NonNullable<Parameters<typeof pluginFetch>[0]> & NonNullable<Parameters<typeof pluginAxios>[0]> {
  const mutations = [...plan.of].filter(([, kind]) => kind === 'mutation').map(([id]) => id);
  return {
    output: { path: CLIENTS_DIR, mode: 'directory' as const },
    importPath: `../${KIND_RUNTIMES.query}`,
    resolver: {
      file: {
        name: (node) =>
          'operationId' in node
            ? KIND_MODULES[plan.of.get(node.operationId) ?? 'query']
            : undefined,
      },
    },
    override: mutations.length
      ? [
          {
            type: 'operationId' as const,
            pattern: new RegExp(`^(?:${mutations.map((id) => RegExp.escape(id)).join('|')})$`),
            options: { importPath: `../${KIND_RUNTIMES.mutation}` },
          },
        ]
      : [],
  };
}

/**
 * Where the React Query plugin writes each hook, which its plugin names from the operation (a
 * suspense or infinite variant after it): in the hooks module of its operation's kind.
 */
function hooksByKind(plan: KindPlan, outDir: string) {
  // The longest first, so `useItemsList` is not taken for `useItems`.
  const hooks = [...plan.of]
    .map(([operationId, kind]) => [hookName(operationId), kind] as const)
    .sort(([a], [b]) => b.length - a.length);
  const folder = path.resolve(outDir, HOOKS_DIR);
  return {
    file: {
      // `this` is the plugin's resolver, the user's merged into it.
      path(this: { hook: { optionsName(): string } }, { baseName }: { baseName: string }) {
        const hookKind = hooks.find(([name]) => baseName.startsWith(name))?.[1];
        if (hookKind) {
          return path.join(folder, `${KIND_MODULES[hookKind]}.ts`);
        }
        // The type of `customOptions`' hook options, which is written beside the hooks under a
        // name of its own; its file's name is cased as the resolver cases file names.
        if (path.parse(baseName).name.toLowerCase() === this.hook.optionsName().toLowerCase()) {
          return path.join(folder, KIND_MODULES.query + '.ts');
        }
        throw new Error(
          `nestjs-endpoints: the React Query plugin names the file of a hook \`${baseName}\`, ` +
            'which is named after none of the operations of the client. A `resolver` in its ' +
            'options may rename hooks, but not their files, which are `use<Operation>.ts`, ' +
            `as \`${hooks.at(-1)?.[0] ?? 'useOrdersList'}.ts\`.`,
        );
      },
    },
  };
}

/**
 * The package's fixed modules a client of `transport` is made of, copies of its templates: the
 * runtime module of each kind, what every transport shares, the transport's own runtime, and the
 * binding of the operations to the client.
 */
function fixedModules(transport: Transport): ModuleFile[] {
  return [...Object.values(KIND_RUNTIMES), 'transport', `${transport}-runtime`, 'binding'].map(
    (name) => copyOf(`${name}.ts`),
  );
}

/** A module of the output dir that is a copy of the package's template of that name. */
const copyOf = (baseName: string): ModuleFile => ({ baseName, copy: template(baseName) });

/**
 * A module of the output dir: the source made from the names of the build's types, or the
 * template it is a copy of.
 */
type ModuleFile = { baseName: string } & (
  | { sourceOf: (names: OperationTypeNames) => string }
  | { copy: string }
);

/** What a wrapper is made from, of the build's types: their names, and whether one is taken. */
type WrapperSource = (names: OperationTypeNames, taken: (name: string) => boolean) => string;

/** A template of the package's, `assets/templates/<name>`: the same from `src/` and `dist/`. */
const template = (name: string) =>
  path.resolve(import.meta.dirname, '../../../assets/templates', name);

/**
 * Inline Kubb plugin that emits our own artifacts as part of the same build:
 * the modules in `files` (into the output dir: the package's fixed modules,
 * copies of its templates whose imports Kubb's parser prints again, and, for
 * react-query, `schemas.ts`), and the source of the namespaced wrapper, which
 * it hands to `wrapper`: the build writes its files in parallel, and the
 * wrapper is written once they all are (`runKubbBuild`).
 */
function emitPlugin(params: {
  name: string;
  outDir: string;
  /** Modules for the output dir, by file name. */
  files: ModuleFile[];
  wrapperSource: WrapperSource;
  /** Takes the wrapper's source, which the build itself doesn't write. */
  wrapper: (source: string) => void;
}) {
  const { name, outDir, files, wrapperSource, wrapper } = params;
  const { createSource, createText } = ast.factory;
  const rawFile = (baseName: string, filePath: string, value: string) => ({
    baseName: baseName as `${string}.${string}`,
    path: filePath,
    sources: [
      createSource({
        name: path.parse(baseName).name,
        nodes: [createText(value)],
      }),
    ],
  });
  const named = files.filter((file) => 'sourceOf' in file);
  return defineExtension({
    kind: 'plugin',
    meta: { name },
    setup(options) {
      for (const file of files) {
        if ('copy' in file) {
          injectFile({
            baseName: file.baseName as `${string}.${string}`,
            path: path.join(outDir, file.baseName),
            copy: file.copy,
          });
        }
      }
      // Once every operation is walked: the names are those plugin-ts's resolver gave them.
      addTemplate(
        defineTemplate({
          kind: 'Operations',
          render({ operations }, ctx) {
            const ts = ctx.getResolver('plugin-ts');
            const byId = new Map(operations.map((node) => [node.operationId, node]));
            const names: OperationTypeNames = {
              options: (operationId) => ts.response.options(byId.get(operationId)!),
            };
            // A name is taken when a type of the build has it: the resolver then gives it, under
            // a key of the wrapper's own, the next free name in its place.
            const taken = (typeName: string) =>
              ts.resolveName({ key: ['nestjs-endpoints', 'wrapper', typeName], name: typeName }) !==
              typeName;
            wrapper(wrapperSource(names, taken));
            return named.map((file) =>
              ast.factory.createFile(
                rawFile(file.baseName, path.join(outDir, file.baseName), file.sourceOf(names)),
              ),
            );
          },
        }),
      );
      return options;
    },
  })({});
}

/**
 * Kubb's storage on disk, with each file written whole (`writeAtomically`): the build writes its
 * files in parallel while a dev server may be reading them.
 */
const wholeFileStorage = createStorage(() => {
  const disk = fsStorage();
  return {
    name: 'fs-whole-files',
    readItem: (key) => disk.readItem(key),
    writeItem: (key, value) => writeAtomically(path.resolve(key), value),
    removeItem: (key) => disk.removeItem(key),
    readKeys: (base) => disk.readKeys(base),
    empty: (base) => disk.empty(base),
  };
});

/**
 * Run one Kubb generation pass into the directory beside `outputFile`
 * (`generated/axios-client/` for `generated/axios-client.ts`), with the
 * wrapper itself at `outputFile`. `root` is the cwd (where the consumer's
 * `outputFile` lives, e.g. `process.cwd() + '/generated/...'`) so Kubb writes
 * the tree exactly at the output directory with no duplicated, cwd-relative
 * copy.
 */
async function runKubbBuild(params: {
  name: string;
  /** The client's own document: its endpoints' operations alone. */
  document: OpenApiDocument;
  /** The kinds of the client's operations. */
  plan: KindPlan;
  outputFile: string;
  /** Modules for the output dir besides Kubb's, by file name. */
  files: ModuleFile[];
  /** Files a plugin writes when they are missing, and leaves to the user after that. */
  userFiles?: string[];
  /** Files a plugin writes that the client doesn't use, removed with what earlier builds left. */
  strayFiles?: string[];
  wrapperSource: WrapperSource;
  hash: string;
  /** What the request functions send through, whose runtime the wrapper builds its clients from. */
  transport: Transport;
  plugins: NonNullable<UserConfig['plugins']>;
}): Promise<void> {
  const {
    name,
    document,
    plan,
    outputFile,
    files,
    userFiles = [],
    strayFiles = [],
    wrapperSource,
    hash,
    transport,
    plugins,
  } = params;
  const outDir = stripExtension(outputFile);
  let wrapper: string | undefined;
  const build = createKubb({
    root: process.cwd(),
    storage: wholeFileStorage(),
    input: document,
    // An integer travels as a JSON number. The document is the one codegen builds, not validated again.
    adapter: adapterOas({ integerType: 'number', validate: false }),
    // What prints the generated modules: the wrapper of a React Query client is a `.tsx`.
    parsers: [parserTs(), parserTsx()],
    output: {
      path: outDir,
      // Kubb writes a file only when its content changed, unless it emptied the folder first:
      // a module that stays the same is then left alone, for whatever watches the folder. The
      // files a build no longer writes are removed below.
      clean: false,
      // Emit verbatim — no formatter/linter dependency, deterministic output.
      format: false,
      lint: false,
    },
    plugins: [
      pluginTs({
        output: { path: TYPES_FILE },
        resolver: operationTypeNames,
        macros: [printedTypes(), componentAliases(document)],
      }),
      // The request functions, and the runtime they call (`.kubb/client.ts`), which the
      // wrapper builds its clients from.
      transport === 'axios' ? pluginAxios(clientsByKind(plan)) : pluginFetch(clientsByKind(plan)),
      ...plugins,
      emitPlugin({
        name,
        outDir,
        files: [...fixedModules(transport), ...files],
        wrapperSource: (names, taken) => hashHeader(hash) + wrapperSource(names, taken),
        wrapper: (source) => {
          wrapper = source;
        },
      }),
    ],
  });
  // The build releases what it holds once it has run, whether it failed or not: the app keeps
  // running after it.
  const { files: written } = await build.build();
  // The wrapper is the last file to change: a dev server that watches the folder sees it only
  // once every module it imports is there. What earlier builds left goes after it, as the
  // wrapper it replaced may still import it.
  await writeWrapper(outputFile, wrapper!);
  const strays = new Set(strayFiles.map((file) => path.resolve(file)));
  await removeOthers(
    outDir,
    new Set(
      [...written.map((file) => file.path), ...userFiles]
        .map((file) => path.resolve(file))
        .filter((file) => !strays.has(file)),
    ),
  );
}

/**
 * Whether `folder`, a path from the generated folder, is one of the layout's own: a folder of the
 * request functions or of the hooks, or Kubb's runtime and what is in it. It is kept, empty or
 * not: a dev server that watches a folder deleted and made again can lose track of it, and keep
 * serving the modules it held before, as Linux's inotify does.
 */
const isLayoutFolder = (folder: string) =>
  folder === CLIENTS_DIR ||
  folder === HOOKS_DIR ||
  folder === RUNTIME_DIR ||
  folder.startsWith(`${RUNTIME_DIR}${path.sep}`);

/**
 * Removes the files under `directory` that are not among `kept`, which are absolute paths: what
 * an earlier build left. Then the folders that leaves empty, but for the layout's own.
 */
async function removeOthers(directory: string, kept: ReadonlySet<string>): Promise<void> {
  const entries = await fs.readdir(directory, { recursive: true, withFileTypes: true });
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

/** Whether `customOptions.importPath` names a file, by a relative or an absolute path, and not a package. */
function isLocalModule(importPath: string): boolean {
  return /^\.\.?\//.test(importPath) || path.isAbsolute(importPath);
}

/** A module's file as the React Query plugin writes it: a `.ts` file when the path has no extension. */
function moduleFile(folder: string, importPath: string): string {
  return path.resolve(folder, path.extname(importPath) ? importPath : `${importPath}.ts`);
}

/**
 * The files of the module `customOptions` names: the user's, when it is a file of theirs, from
 * the generated folder; and, when it is a package, the one the plugin writes in its place from
 * the folder of the hooks, which the hooks don't import.
 */
function customOptionsFiles(
  outDir: string,
  customOptions: ReactQueryPluginOptions['customOptions'],
): { userFiles: string[]; strayFiles: string[] } {
  if (!customOptions) {
    return { userFiles: [], strayFiles: [] };
  }
  const { importPath } = customOptions;
  return isLocalModule(importPath)
    ? { userFiles: [moduleFile(outDir, importPath)], strayFiles: [] }
    : { userFiles: [], strayFiles: [moduleFile(path.join(outDir, HOOKS_DIR), importPath)] };
}

/**
 * `customOptions` as the React Query plugin reads it, which takes a relative `importPath` from
 * the folder of the hooks: the user gives it from the generated folder, which holds that one.
 */
function hooksCustomOptions(
  customOptions: ReactQueryPluginOptions['customOptions'],
): ReactQueryPluginOptions['customOptions'] {
  return customOptions && /^\.\.?\//.test(customOptions.importPath)
    ? { ...customOptions, importPath: path.posix.join('..', customOptions.importPath) }
    : customOptions;
}

/** Generate an axios or fetch client using Kubb. */
export async function generateClient(params: {
  transport: Transport;
  /** The client's descriptors, already filtered to its namespaces. */
  descriptors: EndpointDescriptor[];
  /** The client's own document: its endpoints' operations alone. */
  document: OpenApiDocument;
  /** Namespace chain (joined with `/`) → the description written above its bucket. */
  tagDescriptions: Record<string, string>;
  outputFile: string;
  /** Written into the wrapper's first line, for change detection. */
  hash: string;
}): Promise<void> {
  const { transport, descriptors, document, tagDescriptions, outputFile, hash } = params;
  const plan = kindPlan(descriptors);
  await runKubbBuild({
    name: `plugin-nestjs-endpoints-${transport}`,
    document,
    plan,
    outputFile,
    files: [],
    wrapperSource: (_, taken) =>
      buildWrapperSource({
        transport,
        descriptors,
        document,
        kinds: plan.kinds,
        imports: treeImports(outputFile, transport),
        taken,
        tagDescriptions,
      }),
    hash,
    transport,
    plugins: [],
  });
}

/**
 * Generate a react-query client using Kubb.
 *
 * It sends through fetch: the hooks call the same request functions the
 * client's methods expose, which `@kubb/plugin-fetch` writes, and
 * unwrap the response's data themselves. They read their client from React
 * context via `bindHook`. Each operation's request schemas go into
 * `schemas.ts` in the generated tree.
 */
export async function generateReactQueryClient(params: {
  /** The client's descriptors, already filtered to its namespaces. */
  descriptors: EndpointDescriptor[];
  /** The shared schemas of the whole app. */
  shared: SharedSchemas;
  /** The client's own document: its endpoints' operations alone. */
  document: OpenApiDocument;
  /** Namespace chain (joined with `/`) → the description written above its bucket. */
  tagDescriptions: Record<string, string>;
  outputFile: string;
  options?: ReactQueryPluginOptions;
  /** Written into the wrapper's first line, for change detection. */
  hash: string;
}): Promise<void> {
  const { descriptors, shared, document, tagDescriptions, outputFile, options, hash } = params;
  const plan = kindPlan(descriptors);
  const requestSchemas = collectRequestSchemas(descriptors, shared);
  const { helperKinds, overrides } = reactQueryKinds(descriptors, options, document);
  const react: ReactLayer = { helperKinds, requestSchemaNames: new Set(requestSchemas.keys()) };
  await runKubbBuild({
    name: 'plugin-nestjs-endpoints-react-query',
    document,
    plan,
    outputFile,
    files: [
      {
        baseName: 'schemas.ts',
        sourceOf: (names) =>
          buildSchemasModuleSource({
            entries: requestSchemas.values(),
            typesImport: './types',
            optionsType: (operationId) => names.options(operationId),
          }),
      },
      copyOf('context.ts'),
    ],
    wrapperSource: (_, taken) =>
      buildWrapperSource({
        transport: 'fetch',
        descriptors,
        document,
        kinds: plan.kinds,
        imports: treeImports(outputFile, 'fetch'),
        taken,
        tagDescriptions,
        react,
      }),
    // The plugin writes the module `customOptions` names, which its hooks import, when it is
    // not there: for the user to fill in.
    ...customOptionsFiles(stripExtension(outputFile), options?.customOptions),
    hash,
    transport: 'fetch',
    plugins: [
      pluginReactQuery({
        ...options,
        client: 'fetch',
        // The generated folder, which holds the module `customOptions` names; the hooks are
        // in a folder of their own in it.
        output: { path: '.', mode: 'directory' },
        customOptions: hooksCustomOptions(options?.customOptions),
        // The user's resolver, then where the hooks of each kind are written.
        resolver: [
          options?.resolver ?? [],
          hooksByKind(plan, stripExtension(outputFile)),
        ].flat() as never,
        queryKey: queryKeyWithHeaders(options?.queryKey),
        // The builder, not the HTTP method, decides each operation's kind.
        override: overrides as NonNullable<ReactQueryPluginOptions['override']>,
        hooks: true,
      }),
    ],
  });
}
