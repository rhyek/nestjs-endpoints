import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Module, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { setupCodegen } from 'nestjs-endpoints';
import { z } from 'zod';
import { AppModule } from '../src/app.module';
import clinicsRouter from '../src/clinics/router';
import api from './api';
import { run } from './installed-project';

const appDirectory = path.resolve(import.meta.dirname, '..');

// The compiler options a front end made with Vite has, as TanStack's scaffold writes them: a
// generated client is compiled by the project it is written into, with that project's rules.
const strict = {
  target: 'ES2022',
  jsx: 'react-jsx',
  module: 'ESNext',
  lib: ['ES2022', 'DOM', 'DOM.Iterable'],
  types: [],
  moduleResolution: 'bundler',
  allowImportingTsExtensions: true,
  verbatimModuleSyntax: true,
  noEmit: true,
  skipLibCheck: true,
  strict: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  noFallthroughCasesInSwitch: true,
  noUncheckedSideEffectImports: true,
};

/** Whether `wrapper` exports a name of its own `name`, declared or re-exported from its folder. */
function exportsOwn(wrapper: string, name: string): boolean {
  return new RegExp(
    `^export (?:(?:type|const|class) ${name}\\b|(?:type )?\\{[^}]*\\b${name}\\b[^}]*\\} from '\\./)`,
    'm',
  ).test(wrapper);
}

describe(
  'a generated client, compiled by a front end with strict settings',
  { timeout: 120_000 },
  () => {
    let dir: string;

    beforeEach(async () => {
      // Inside the test app, whose `generated/` is ignored: the clients import axios, React and
      // TanStack Query from where they are written.
      await mkdir(path.join(appDirectory, 'generated'), { recursive: true });
      dir = await mkdtemp(path.join(appDirectory, 'generated/strict-'));
    });

    afterEach(() => rm(dir, { recursive: true, force: true }));

    /** Writes every kind of client for `module` into `dir`, and compiles them. */
    async function compiled(module: Type) {
      const app = await NestFactory.create(module, { logger: false });
      try {
        await setupCodegen(app, {
          clients: [
            { type: 'axios', outputFile: path.join(dir, 'axios-client.ts') },
            { type: 'fetch', outputFile: path.join(dir, 'fetch-client.ts') },
            { type: 'react-query', outputFile: path.join(dir, 'react-query-client.tsx') },
          ],
        });
      } finally {
        await app.close();
      }
      await writeFile(
        path.join(dir, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: strict, include: ['**/*.ts', '**/*.tsx'] }),
      );
      const tsc = path.join(appDirectory, 'node_modules/typescript/bin/tsc');
      return run(process.execPath, [tsc, '-p', dir]).then(
        () => '',
        (error: unknown) => {
          const { stdout, stderr } = error as { stdout: string; stderr: string };
          return stdout + stderr;
        },
      );
    }

    test('of an app with no endpoints', async () => {
      @Module({})
      class EmptyModule {}

      expect(await compiled(EmptyModule)).toBe('');
    });

    test('of an app with one query and one mutation', async () => {
      @Module({
        controllers: [
          api.query({
            route: '/fruits/:fruitId/view',
            path: z.object({ fruitId: z.coerce.number() }),
            query: z.object({ ripe: z.stringbool().optional() }),
            output: z.object({ name: z.string(), color: z.string() }),
            handler: () => ({ name: 'apple', color: 'red' }),
          }),
          api.mutation({
            route: '/fruits/add',
            input: z.object({ name: z.string(), color: z.string() }),
            output: z.object({ id: z.number() }),
            handler: () => ({ id: 1 }),
          }),
        ],
      })
      class FruitsModule {}

      expect(await compiled(FruitsModule)).toBe('');
    });

    test('of an app with an endpoint at its root, which the client calls `root`', async () => {
      @Module({
        controllers: [
          api.query({
            route: '/',
            method: 'get',
            output: z.object({ ok: z.boolean() }),
            handler: () => ({ ok: true }),
          }),
        ],
      })
      class RootModule {}

      expect(await compiled(RootModule)).toBe('');
      expect(await readFile(path.join(dir, 'axios-client.ts'), 'utf-8')).toContain(
        'root: _bind.client(_ops.root, _query)',
      );
    });

    test("of an app whose operations' types have the names of the client's own types", async () => {
      // Each of the client's own types, `QueryOperationOptions` and `MutationOperationOptions`,
      // is the request type of one of these: a query and a mutation.
      const named = (route: string) =>
        (route.startsWith('/mutation') ? api.mutation : api.query)({
          route,
          input: z.object({ name: z.string() }),
          output: z.object({ id: z.number() }),
          handler: () => ({ id: 1 }),
        });
      @Module({
        controllers: [named('/query-operation'), named('/mutation-operation')],
      })
      class NamesModule {}

      expect(await compiled(NamesModule)).toBe('');
      const wrapper = await readFile(path.join(dir, 'react-query-client.tsx'), 'utf-8');
      for (const name of ['QueryOperationOptions', 'MutationOperationOptions']) {
        // The client leaves its own out, and the operation's is the one exported.
        expect(exportsOwn(wrapper, name)).toBe(false);
      }
    });

    test("of an app whose schemas have the names of the client's own types", async () => {
      @Module({
        controllers: [
          api.mutation({
            route: '/plans/save',
            input: z.object({ name: z.string() }).meta({ id: 'MutationOperationOptions' }),
            output: z.object({ saved: z.boolean() }).meta({ id: 'QueryRetry' }),
            handler: () => ({ saved: true }),
          }),
        ],
      })
      class SchemaModule {}

      expect(await compiled(SchemaModule)).toBe('');
      const wrapper = await readFile(path.join(dir, 'fetch-client.ts'), 'utf-8');
      expect(exportsOwn(wrapper, 'MutationOperationOptions')).toBe(false);
      expect(exportsOwn(wrapper, 'QueryRetry')).toBe(false);
      expect(exportsOwn(wrapper, 'QueryOperationOptions')).toBe(true);
    });

    test("of an app whose schemas have the names of the client's errors, config and type", async () => {
      // Kubb names a schema's type in PascalCase: `response-error` is `ResponseError` too.
      const ids = [
        'response-error',
        'ConnectionError',
        'RequestSchema',
        'ApiClient',
        'ApiClientConfig',
      ];
      @Module({
        controllers: ids.map((id, index) =>
          api.mutation({
            route: `/named/${index}`,
            input: z.object({ name: z.string() }).meta({ id }),
            handler: () => null,
          }),
        ),
      })
      class SchemaModule {}

      expect(await compiled(SchemaModule)).toBe('');
      for (const file of ['axios-client.ts', 'fetch-client.ts', 'react-query-client.tsx']) {
        const wrapper = await readFile(path.join(dir, file), 'utf-8');
        for (const name of [
          'ResponseError',
          'ConnectionError',
          'RequestSchema',
          'ApiClient',
          'ApiClientConfig',
        ]) {
          expect(exportsOwn(wrapper, name), `${file}: ${name}`).toBe(false);
        }
        // Their guards have names of their own.
        expect(exportsOwn(wrapper, 'isResponseError'), file).toBe(true);
        expect(exportsOwn(wrapper, 'isConnectionError'), file).toBe(true);
      }
    });

    test("of an app with none of the client's names, which exports them all", async () => {
      @Module({
        controllers: [
          api.query({
            route: '/plain',
            output: z.object({ ok: z.boolean() }),
            handler: () => ({ ok: true }),
          }),
        ],
      })
      class PlainModule {}

      expect(await compiled(PlainModule)).toBe('');
      const wrapper = await readFile(path.join(dir, 'react-query-client.tsx'), 'utf-8');
      for (const name of [
        'ResponseError',
        'isResponseError',
        'ConnectionError',
        'isConnectionError',
        'RequestSchema',
        'ApiClient',
        'ApiClientConfig',
        'QueryRetry',
        'QueryOperationOptions',
        'MutationOperationOptions',
      ]) {
        expect(exportsOwn(wrapper, name), name).toBe(true);
      }
    });

    test("of an app whose router lists another's, with params, a query and a body under both", async () => {
      @Module({
        imports: [
          // Lists the shared router under its own base path, with what its endpoints expect.
          clinicsRouter,
        ],
      })
      class ListingModule {}

      expect(await compiled(ListingModule)).toBe('');
      const client = await readFile(path.join(dir, 'axios-client.ts'), 'utf-8');
      // Under the namespaces of both routers, with the library's description on its own.
      expect(client).toMatch(/clinics: \{\s+\/\*\* What the apps share \*\/\s+shared: \{/);
      const written = await Promise.all(
        (await readdir(dir, { recursive: true, withFileTypes: true }))
          .filter((entry) => entry.isFile())
          .map((entry) => readFile(path.join(entry.parentPath, entry.name), 'utf-8')),
      );
      // The route is under both base paths, with the path parameter of each router.
      expect(written.join('\n')).toMatch(
        /\/clinics\/[^'"`\n]*clinicId[^'"`\n]*\/common\/items\/[^'"`\n]*itemId[^'"`\n]*\/view/,
      );
    });

    test('of this test app, with every kind of endpoint it has', async () => {
      expect(await compiled(AppModule)).toBe('');
    });
  },
);
