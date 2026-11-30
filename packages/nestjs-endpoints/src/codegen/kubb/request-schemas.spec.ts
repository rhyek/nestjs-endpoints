import { resolverTs } from '@kubb/plugin-ts';
import { createFileSystem } from 'typescript/fs';
import { API } from 'typescript/sync';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { clientSourceOf } from '../../../test/client-source';
import type { EndpointDescriptor } from '../../descriptors';
import { router } from '../../endpoint-router';
import type { JsonSchema } from '../../zod-to-openapi';
import { buildSchemasModuleSource, collectRequestSchemas } from './request-schemas';

/** An endpoint, as far as its request schemas read it: its parameters, and its body. */
type Operation = { operationId: string; parameters?: Parameter[]; body?: JsonSchema };
type Parameter = { name: string; in: string; required: boolean; schema: JsonSchema };

/** The object of `parameters`, as `toJsonSchema` converts an object of them. */
function objectOf(parameters: Parameter[]) {
  const required = parameters.filter((p) => p.required).map((p) => p.name);
  return {
    json: {
      type: 'object',
      properties: Object.fromEntries(parameters.map((p) => [p.name, p.schema])),
      ...(required.length > 0 && { required }),
    },
    components: {},
    parameters: parameters.map(({ name, required: isRequired, schema }) => ({
      name,
      required: isRequired,
      schema,
      shape: 'value' as const,
    })),
  };
}

/** The descriptors of `operations`, beside `schemas` as the app's shared schemas. */
function descriptorsOf(operations: Operation[]) {
  return operations.map(({ operationId, parameters = [], body }, i): EndpointDescriptor => {
    const at = (where: string) => parameters.filter((p) => p.in === where);
    return {
      operationId,
      kind: 'mutation',
      method: 'post',
      url: `/${i}`,
      pathParams: at('path').map(({ name, schema }) => ({ name, schema })),
      ...(at('query').length > 0 && { query: objectOf(at('query')) }),
      ...(at('header').length > 0 && { headers: objectOf(at('header')) }),
      ...(body && { input: { json: body, components: {} } }),
      namespaceChain: [],
      tags: [],
      status: 200,
    };
  });
}

/** `collectRequestSchemas` of `operations`, with `schemas` as the app's shared schemas. */
function collect(operations: Operation[], schemas: Record<string, JsonSchema> = {}) {
  return collectRequestSchemas(descriptorsOf(operations), { schemas, renamed: new Map() });
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const parameter = (name: string, location: string, schema: JsonSchema, required = true) => ({
  name,
  in: location,
  required,
  schema,
});

// Builds the spec's endpoints, each set up as it is built: the router itself is never loaded.
const r = router();

/** TypeScript's syntax errors in `source`, parsed as a `.ts` file. */
function syntaxErrors(source: string): string[] {
  const config = '/virtual/tsconfig.json';
  const file = '/virtual/schemas.ts';
  const api = new API();
  const fileSystem = createFileSystem([
    [config, JSON.stringify({ files: [file] })],
    [file, source],
  ]);
  try {
    const snapshot = api.createSnapshot({ fileSystem, openProjects: [config] });
    const { program } = snapshot.getConfiguredProject(config)!;
    return program.getSyntacticDiagnostics(file).map((d) => d.text);
  } finally {
    api.close();
  }
}

describe('collectRequestSchemas', () => {
  test('a body is the request body schema, with its $ref resolved', () => {
    const login = {
      type: 'object',
      properties: { email: { type: 'string' } },
      required: ['email'],
    };
    const entries = collect([{ operationId: 'AuthLogin', body: ref('AuthLoginInput') }], {
      AuthLoginInput: login,
    });
    expect([...entries]).toEqual([
      ['authLogin', { operationId: 'AuthLogin', schemas: { input: login } }],
    ]);
  });

  test('nested $refs are resolved at every depth, inside properties, items, oneOf and allOf', () => {
    const address = { type: 'object', properties: { city: { type: 'string' } } };
    const tag = { type: 'string', enum: ['a', 'b'] };
    const named = { type: 'object', properties: { name: { type: 'string' } } };
    const entries = collect([{ operationId: 'ProfileUpdate', body: ref('ProfileUpdateInput') }], {
      ProfileUpdateInput: {
        type: 'object',
        properties: {
          address: { oneOf: [ref('Address'), { type: 'null' }] },
          tags: { type: 'array', items: ref('Tag') },
          owner: { allOf: [ref('Named'), { description: 'who' }] },
        },
      },
      Address: address,
      Tag: tag,
      Named: named,
    });
    const schema = entries.get('profileUpdate')!.schemas.input;
    expect(schema).toEqual({
      type: 'object',
      properties: {
        address: { oneOf: [address, { type: 'null' }] },
        tags: { type: 'array', items: tag },
        owner: { allOf: [named, { description: 'who' }] },
      },
    });
    expect(JSON.stringify(schema)).not.toContain('$ref');
  });

  test('a $ref with sibling keywords keeps them over the referenced schema', () => {
    const entries = collect(
      [
        {
          operationId: 'A',
          body: { type: 'object', properties: { at: { ...ref('Point'), description: 'where' } } },
        },
      ],
      { Point: { type: 'object', description: 'a point' } },
    );
    expect(entries.get('a')!.schemas.input!.properties).toEqual({
      at: { type: 'object', description: 'where' },
    });
  });

  test('a schema referenced twice without recursion is resolved both times', () => {
    const point = { type: 'object', properties: { x: { type: 'number' } } };
    const entries = collect(
      [
        {
          operationId: 'A',
          body: { type: 'object', properties: { from: ref('Point'), to: ref('Point') } },
        },
      ],
      { Point: point },
    );
    expect(entries.get('a')!.schemas.input!.properties).toEqual({ from: point, to: point });
  });

  test('the parameters of each location are an object of them, required as each is, with their $refs resolved', () => {
    const slug = { type: 'string', pattern: '^[a-z-]+$' };
    const entries = collect(
      [
        {
          operationId: 'RecipesView',
          parameters: [
            parameter('id', 'path', { type: 'number' }),
            parameter('slug', 'path', ref('Slug')),
            parameter('q', 'query', { type: 'string' }),
            parameter('page', 'query', { type: 'number' }, false),
            parameter('X-Trace', 'header', { type: 'string' }, false),
          ],
          body: { type: 'object' },
        },
      ],
      { Slug: slug },
    );
    expect(entries.get('recipesView')!.schemas).toEqual({
      path: {
        type: 'object',
        properties: { id: { type: 'number' }, slug },
        required: ['id', 'slug'],
      },
      query: {
        type: 'object',
        properties: { q: { type: 'string' }, page: { type: 'number' } },
        required: ['q'],
      },
      headers: { type: 'object', properties: { 'X-Trace': { type: 'string' } } },
      input: { type: 'object' },
    });
  });

  test('an operation with no parameters and no body has no entry', () => {
    expect(collect([{ operationId: 'ArticlesLatest' }]).size).toBe(0);
  });

  test('a recursive schema stops with an error naming the operation', () => {
    expect(() =>
      collect([{ operationId: 'TreeSave', body: ref('Node') }], {
        Node: { type: 'object', properties: { children: { type: 'array', items: ref('Node') } } },
      }),
    ).toThrow(/TreeSave/);
  });

  test('a discriminator keeps its property name but not its mapping into the document', () => {
    const cat = { type: 'object', properties: { kind: { type: 'string', const: 'cat' } } };
    const entries = collect(
      [
        {
          operationId: 'PetsCreate',
          body: {
            oneOf: [ref('Cat')],
            discriminator: { propertyName: 'kind', mapping: { cat: '#/components/schemas/Cat' } },
          },
        },
      ],
      { Cat: cat },
    );
    const schema = entries.get('petsCreate')!.schemas.input;
    expect(schema).toEqual({ oneOf: [cat], discriminator: { propertyName: 'kind' } });
    expect(JSON.stringify(schema)).not.toContain('#/components/');
  });

  test('a property named like a keyword is a field, and its schema is resolved', () => {
    const entries = collect(
      [
        {
          operationId: 'A',
          body: { type: 'object', properties: { $ref: { type: 'string' }, default: ref('B') } },
        },
      ],
      { B: { type: 'number' } },
    );
    expect(entries.get('a')!.schemas.input!.properties).toEqual({
      $ref: { type: 'string' },
      default: { type: 'number' },
    });
  });

  test('data keywords are copied as they are, $ref-shaped values included', () => {
    const data = { $ref: '#/components/schemas/Missing' };
    const schema = {
      type: 'object',
      default: data,
      const: data,
      enum: [data],
      examples: [data],
      example: data,
    };
    const { input } = collect([{ operationId: 'A', body: schema }]).get('a')!.schemas;
    expect(input).toEqual(schema);
    expect(input!.default).not.toBe(data);
  });

  test('the shared schemas are not changed', () => {
    const schemas = {
      AInput: { type: 'object', properties: { b: ref('B') } },
      B: { type: 'string' },
    };
    const before = structuredClone(schemas);
    collect([{ operationId: 'A', body: ref('AInput') }], schemas).get('a')!.schemas.input!.extra =
      true;
    expect(schemas).toEqual(before);
  });

  test("are the endpoint's own schemas: a literal a `const`, every example kept, a strict object's keywords", async () => {
    const { descriptors, shared } = await clientSourceOf([
      r.mutation({
        route: '/pay',
        query: z.strictObject({ page: z.number().meta({ examples: [1, 2] }) }),
        input: z.object({ method: z.literal('card') }),
        handler: () => null,
      }),
    ]);

    const { schemas } = collectRequestSchemas(descriptors, shared).get('pay')!;

    expect(schemas.input).toEqual({
      type: 'object',
      properties: { method: { type: 'string', const: 'card' } },
      required: ['method'],
    });
    expect(schemas.query).toEqual({
      type: 'object',
      properties: { page: { type: 'number', examples: [1, 2] } },
      required: ['page'],
      additionalProperties: false,
    });
  });
});

describe('buildSchemasModuleSource', () => {
  // The request types as `@kubb/plugin-ts` names them when no other type has the name.
  const optionsType = (operationId: string) => `${resolverTs.name(operationId)}Options`;
  const source = buildSchemasModuleSource({
    entries: [
      {
        operationId: 'AuthLogin',
        schemas: {
          input: {
            type: 'object',
            properties: { email: { type: 'string' } },
          },
        },
      },
      {
        operationId: 'Greet',
        schemas: {
          path: {
            type: 'object',
            properties: { id: { type: 'string' } },
          },
          query: {
            type: 'object',
            properties: { name: { type: 'string' } },
          },
          headers: {
            type: 'object',
            properties: { 'X-Trace': { type: 'string' } },
          },
          input: { type: 'object' },
        },
      },
    ],
    typesImport: './types',
    optionsType,
  });

  test('the module source types each group with its request type and parses as TypeScript', () => {
    expect(source).toContain(
      `export const authLogin: { input: RequestSchema<NonNullable<AuthLoginOptions['body']>> } =`,
    );
    expect(source).toContain(
      `export const greet: { path: RequestSchema<NonNullable<GreetOptions['path']>>; query: RequestSchema<NonNullable<GreetOptions['query']>>; headers: RequestSchema<NonNullable<GreetOptions['headers']>>; input: RequestSchema<NonNullable<GreetOptions['body']>> } =`,
    );
    expect(source).toContain(`export type RequestSchema<T> = {`);
    expect(source).toContain(`import type { AuthLoginOptions, GreetOptions } from './types';`);
    expect(syntaxErrors(source)).toEqual([]);
  });

  test('names each export and request type as Kubb names them', () => {
    const named = buildSchemasModuleSource({
      entries: [
        { operationId: 'OauthOauth2callback', schemas: { input: { type: 'object' } } },
        { operationId: 'Delete', schemas: { input: { type: 'object' } } },
      ],
      typesImport: './types',
      optionsType,
    });
    expect(named).toContain(
      `export const oauthOauth2Callback: { input: RequestSchema<NonNullable<OauthOauth2CallbackOptions['body']>> } =`,
    );
    expect(named).toContain(
      `export const _delete: { input: RequestSchema<NonNullable<DeleteOptions['body']>> } =`,
    );
    expect(named).toContain(
      `import type { DeleteOptions, OauthOauth2CallbackOptions } from './types';`,
    );
  });
});
