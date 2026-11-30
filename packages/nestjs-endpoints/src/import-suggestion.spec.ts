import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compiled } from '../test/compiled';
import { fixLines, importSpecifier } from './import-suggestion';

/**
 * A project in a folder of its own, outside this package (whose tsconfig would be found above
 * it): its files by path, and the path of a file in it.
 */
function project(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nestjs-endpoints-imports-'));
  for (const [rel, contents] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), contents);
  }
  return (rel: string) => path.join(dir, rel);
}

/** How `src/endpoints/teams/invite.endpoint.ts` imports its folder's router. */
const suggested = (at: (rel: string) => string) =>
  importSpecifier(
    at('src/endpoints/teams/invite.endpoint.ts'),
    at('src/endpoints/teams/router.ts'),
  );

describe('the import of the router a file is built with', () => {
  test('names the TypeScript file where the project imports TypeScript files', () => {
    const at = project({
      // A comment, a string with `//` in it, and a trailing comma, as a tsconfig may have them.
      'tsconfig.json':
        '{\n  // TypeScript files by their name\n  "$schema": "https://json.schemastore.org/tsconfig",\n' +
        '  "compilerOptions": { "allowImportingTsExtensions": true, "noEmit": true, },\n}\n',
    });
    expect(suggested(at)).toBe('./router.ts');
  });

  test('names the TypeScript file where the project rewrites the extensions of its imports', () => {
    const at = project({
      'tsconfig.json': '{ "compilerOptions": { "rewriteRelativeImportExtensions": true } }',
    });
    expect(suggested(at)).toBe('./router.ts');
  });

  test('ends in .js where the project resolves modules as Node does', () => {
    const at = project({
      'tsconfig.json':
        '{ "compilerOptions": { "module": "NodeNext", "moduleResolution": "NodeNext" } }',
    });
    expect(suggested(at)).toBe('./router.js');
  });

  test('ends in .js where the module setting alone says Node', () => {
    const at = project({ 'tsconfig.json': '{ "compilerOptions": { "module": "node16" } }' });
    expect(suggested(at)).toBe('./router.js');
  });

  test('has no extension where the project resolves modules as a bundler does', () => {
    const at = project({
      'tsconfig.json':
        '{ "compilerOptions": { "module": "preserve", "moduleResolution": "bundler" } }',
    });
    expect(suggested(at)).toBe('./router');
  });

  test('has no extension where the module setting preserve has TypeScript resolve as a bundler', () => {
    const at = project({ 'tsconfig.json': '{ "compilerOptions": { "module": "preserve" } }' });
    expect(suggested(at)).toBe('./router');
  });

  test('reads the options of a config the tsconfig extends, under its own', () => {
    const at = project({
      'tsconfig.base.json':
        '{ "compilerOptions": { "moduleResolution": "bundler", "allowImportingTsExtensions": true } }',
      'tsconfig.json':
        '{ "extends": "./tsconfig.base", "compilerOptions": { "allowImportingTsExtensions": false } }',
    });
    expect(suggested(at)).toBe('./router');
  });

  test("reads the configs a tsconfig extends in their order, a package's by its path in it", () => {
    const at = project({
      'node_modules/@base/tsconfig/package.json': '{ "name": "@base/tsconfig" }',
      'node_modules/@base/tsconfig/node.json':
        '{ "compilerOptions": { "moduleResolution": "nodenext" } }',
      'tsconfig.bundler.json': '{ "compilerOptions": { "moduleResolution": "bundler" } }',
      'tsconfig.json': '{ "extends": ["@base/tsconfig/node", "./tsconfig.bundler.json"] }',
    });
    expect(suggested(at)).toBe('./router');
  });

  test('reads a config that extends itself once', () => {
    const at = project({
      'tsconfig.json':
        '{ "extends": "./tsconfig.json", "compilerOptions": { "moduleResolution": "bundler" } }',
    });
    expect(suggested(at)).toBe('./router');
  });

  test("reads the options of a package's config that the tsconfig extends", () => {
    const at = project({
      'node_modules/@base/tsconfig/package.json': '{ "name": "@base/tsconfig" }',
      'node_modules/@base/tsconfig/tsconfig.json':
        '{ "compilerOptions": { "moduleResolution": "bundler" } }',
      'tsconfig.json': '{ "extends": "@base/tsconfig" }',
    });
    expect(suggested(at)).toBe('./router');
  });

  test('takes the nearest tsconfig above the file', () => {
    const at = project({
      'tsconfig.json': '{ "compilerOptions": { "moduleResolution": "bundler" } }',
      'src/tsconfig.json': '{ "compilerOptions": { "module": "nodenext" } }',
    });
    expect(suggested(at)).toBe('./router.js');
  });

  test('ends in .js where no tsconfig says, or one cannot be read', () => {
    expect(suggested(project({}))).toBe('./router.js');
    expect(suggested(project({ 'tsconfig.json': '{ not json' }))).toBe('./router.js');
  });

  describe("keeps the router file's own kind of module", () => {
    const configs = {
      'TypeScript files': '{ "compilerOptions": { "allowImportingTsExtensions": true } }',
      "Node's resolution": '{ "compilerOptions": { "module": "nodenext" } }',
      "a bundler's resolution": '{ "compilerOptions": { "moduleResolution": "bundler" } }',
    };
    const specifiers = (router: string) =>
      Object.values(configs).map((config) => {
        const at = project({ 'tsconfig.json': config });
        return importSpecifier(at('src/teams/invite.endpoint.ts'), at(`src/teams/${router}`));
      });

    test('a .ts router file, as the project imports its TypeScript files', () => {
      expect(specifiers('router.ts')).toEqual(['./router.ts', './router.js', './router']);
    });

    test('a .tsx file by its own name where the project imports TypeScript files', () => {
      expect(specifiers('router.tsx')).toEqual(['./router.tsx', './router.js', './router']);
    });

    test('an .mts router file, as an ES module, with its extension under a bundler too', () => {
      expect(specifiers('router.mts')).toEqual(['./router.mts', './router.mjs', './router.mjs']);
    });

    test('a .cts router file, as a CommonJS module, with its extension under a bundler too', () => {
      expect(specifiers('router.cts')).toEqual(['./router.cts', './router.cjs', './router.cjs']);
    });

    test('a .js router file by its own name, which a bundler finds without it', () => {
      expect(specifiers('router.js')).toEqual(['./router.js', './router.js', './router']);
    });

    test('an .mjs or a .cjs router file by its own name', () => {
      expect(specifiers('router.mjs')).toEqual(['./router.mjs', './router.mjs', './router.mjs']);
      expect(specifiers('router.cjs')).toEqual(['./router.cjs', './router.cjs', './router.cjs']);
    });
  });

  test('goes up to a router in a folder above', () => {
    const at = project({ 'tsconfig.json': '{ "compilerOptions": { "module": "nodenext" } }' });
    expect(
      importSpecifier(
        at('src/endpoints/teams/$teamId/router.ts'),
        at('src/endpoints/teams/router.ts'),
      ),
    ).toBe('../router.js');
  });
});

test('the lines that build a file with a router are its import and the call', () => {
  const at = project({ 'tsconfig.json': '{ "compilerOptions": { "module": "nodenext" } }' });
  expect(
    fixLines('mutation', at('src/endpoints/invite.endpoint.ts'), at('src/endpoints/router.ts')),
  ).toBe("  import router from './router.js';\n\n  export default router.mutation({ ... });");
});

test('the lines for compiled files import the source files they are compiled from', () => {
  const at = project({
    'tsconfig.json': '{ "compilerOptions": { "allowImportingTsExtensions": true } }',
  });
  expect(
    fixLines(
      'query',
      compiled(at(''), 'endpoints/invite.endpoint.ts'),
      compiled(at(''), 'endpoints/router.ts'),
    ),
  ).toBe("  import router from './router.ts';\n\n  export default router.query({ ... });");
});
