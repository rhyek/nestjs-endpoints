import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { EndpointDescriptor } from '../descriptors';
import { clientHash, printedTagDescriptions, readClientHash } from './hash';

function descriptor(name: Record<string, unknown> = { type: 'string' }): EndpointDescriptor {
  return {
    operationId: 'UserCreate',
    kind: 'mutation',
    method: 'post',
    url: '/user/create',
    pathParams: [],
    namespaceChain: ['user'],
    tags: [],
    status: 200,
    input: {
      json: { $ref: '#/components/schemas/UserCreateInput' },
      components: {
        UserCreateInput: {
          type: 'object',
          properties: { name },
          required: ['name'],
        },
      },
    },
    output: {
      json: { $ref: '#/components/schemas/User' },
      components: {},
    },
  };
}

const versions = { 'nestjs-endpoints': '1.0.0' };

/** A client's own document, as far as the hash reads one: anything in it. */
const document = (user: Record<string, unknown> = { id: { type: 'number' } }) => ({
  openapi: '3.1.1',
  paths: { '/user/create': { post: { operationId: 'UserCreate', responses: { '200': {} } } } },
  components: { schemas: { User: { type: 'object', properties: user, required: ['id'] } } },
});

function hashOf(overrides: Partial<Parameters<typeof clientHash>[0]> = {}): string {
  return clientHash({
    document: document(),
    descriptors: [descriptor()],
    client: { type: 'axios' },
    versions,
    ...overrides,
  });
}

test('stable across runs', () => {
  expect(hashOf()).toMatch(/^[0-9a-f]{64}$/);
  expect(hashOf()).toBe(hashOf());
  // Key order is not part of the hash.
  expect(
    hashOf({
      document: {
        components: {
          schemas: {
            User: { required: ['id'], properties: { id: { type: 'number' } }, type: 'object' },
          },
        },
        paths: document().paths,
        openapi: '3.1.1',
      },
    }),
  ).toBe(hashOf());
});

test('changes with a schema', () => {
  expect(hashOf({ descriptors: [descriptor({ type: 'number' })] })).not.toBe(hashOf());
  expect(hashOf({ document: document({ id: { type: 'string' } }) })).not.toBe(hashOf());
});

test("changes with an endpoint's description", () => {
  const described = (description: string) =>
    hashOf({ descriptors: [{ ...descriptor(), description }] });
  expect(described('One')).toBe(described('One'));
  expect(described('One')).not.toBe(described('Two'));
});

test('changes with the kind alone', () => {
  expect(hashOf({ descriptors: [{ ...descriptor(), kind: 'query' }] })).not.toBe(hashOf());
});

test('changes with the client type alone', () => {
  expect(hashOf({ client: { type: 'react-query' } })).not.toBe(
    hashOf({ client: { type: 'axios' } }),
  );
});

test('changes with namespaces or options', () => {
  const base = hashOf({ client: { type: 'react-query' } });
  expect(hashOf()).not.toBe(base);
  expect(hashOf({ client: { type: 'react-query', namespaces: ['user'] } })).not.toBe(base);
  expect(
    hashOf({
      client: { type: 'react-query', options: { suspense: {} } },
    }),
  ).not.toBe(base);
  // Patterns and callbacks are part of the options, though JSON drops them.
  const withPattern = (pattern: RegExp) =>
    hashOf({
      client: {
        type: 'react-query',
        options: { exclude: [{ type: 'operationId', pattern }] },
      },
    });
  expect(withPattern(/^A$/)).not.toBe(withPattern(/^B$/));
  const withQueryKey = (queryKey: () => unknown[]) =>
    hashOf({ client: { type: 'react-query', options: { queryKey } } });
  expect(withQueryKey(() => ['a'])).not.toBe(withQueryKey(() => ['b']));
});

test("changes with a function's body or a regular expression's pattern in the options", () => {
  const withOptions = (options: unknown) => hashOf({ client: { type: 'react-query', options } });
  const keyed = (queryKey: unknown) => withOptions({ queryKey });
  expect(keyed(() => ['a'])).toBe(keyed(() => ['a']));
  expect(keyed(() => ['a'])).not.toBe(keyed(() => ['b']));
  const included = (pattern: RegExp) => withOptions({ include: [{ type: 'path', pattern }] });
  expect(included(/^\/a/)).toBe(included(/^\/a/));
  expect(included(/^\/a/)).not.toBe(included(/^\/b/));
  expect(included(/^\/a/)).not.toBe(included(/^\/a/i));
});

test('changes with the namespace descriptions the wrapper prints', () => {
  const hashWith = (descriptions: Record<string, string>) =>
    hashOf({
      tagDescriptions: printedTagDescriptions(
        [descriptor()],
        new Map(Object.entries(descriptions)),
      ),
    });
  const base = hashWith({ user: 'Users', shop: 'Shop' });
  expect(hashWith({ user: 'Accounts', shop: 'Shop' })).not.toBe(base);
  // No bucket of this client prints the `shop` description.
  expect(hashWith({ user: 'Users', shop: 'Store' })).toBe(base);
});

test('printedTagDescriptions takes every prefix of the client chains', () => {
  const nested = { ...descriptor(), namespaceChain: ['shop', 'recipes'] };
  expect(
    printedTagDescriptions(
      [nested],
      new Map([
        ['shop', 'Shop'],
        ['shop/recipes', 'Recipes'],
        ['shop/orders', 'Orders'],
        ['recipes', 'Not a chain prefix'],
      ]),
    ),
  ).toEqual({ shop: 'Shop', 'shop/recipes': 'Recipes' });
});

test("changes with anything in the client's document", () => {
  const withResponse = document();
  Object.assign(withResponse.paths['/user/create'].post.responses, { '401': {} });
  expect(hashOf({ document: withResponse })).not.toBe(hashOf());
});

test.each(Object.keys(versions))('changes with the version of %s', (name) => {
  expect(hashOf({ versions: { ...versions, [name]: '99.0.0' } })).not.toBe(hashOf());
});

test('readClientHash reads the header', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nestjs-endpoints-hash-'));
  try {
    const hash = hashOf();
    const withHeader = path.join(dir, 'client.ts');
    await writeFile(withHeader, `// nestjs-endpoints: ${hash}\n/**\n * Generated\n */\n`);
    expect(await readClientHash(withHeader)).toBe(hash);

    // A checkout with CRLF line endings, or an editor that adds a BOM.
    const crlf = path.join(dir, 'crlf-client.ts');
    await writeFile(crlf, `// nestjs-endpoints: ${hash}\r\n/**\r\n * Generated\r\n */\r\n`);
    expect(await readClientHash(crlf)).toBe(hash);
    const bom = path.join(dir, 'bom-client.ts');
    await writeFile(bom, `\uFEFF// nestjs-endpoints: ${hash}\n`);
    expect(await readClientHash(bom)).toBe(hash);

    const withoutHeader = path.join(dir, 'old-client.ts');
    await writeFile(withoutHeader, `/**\n * Generated\n */\n`);
    expect(await readClientHash(withoutHeader)).toBeUndefined();

    expect(await readClientHash(path.join(dir, 'missing.ts'))).toBeUndefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
