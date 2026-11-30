import type { Type } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { z } from 'zod';
import { clientSourceOf } from '../../test/client-source';
import type { EndpointDescriptor } from '../descriptors';
import { router } from '../endpoint-router';
import { checkClientSchemas } from './check-schemas';
import type { OpenApiDocument } from './document';

// Builds the spec's endpoints, each set up as it is built: the router itself is never loaded.
const r = router();

/** Checks a client's document whose one operation's body is the component `schema`. */
function checkInput(schema: Record<string, unknown>) {
  const descriptor: EndpointDescriptor = {
    operationId: 'UserCreate',
    kind: 'mutation',
    method: 'post',
    url: '/user/create',
    pathParams: [],
    namespaceChain: [],
    tags: [],
    status: 200,
  };
  const document: OpenApiDocument = {
    openapi: '3.1.1',
    info: {},
    paths: {
      '/user/create': {
        post: {
          operationId: 'UserCreate',
          'x-endpoint-kind': 'mutation',
          requestBody: {
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/UserCreateInput' } },
            },
          },
          responses: { '200': { description: '' } },
        },
      },
    },
    components: { schemas: { UserCreateInput: schema } },
  };
  checkClientSchemas(document, [descriptor]);
}

/** Checks the document of a client of `endpoints`. */
async function checking(...endpoints: Type[]) {
  const { document, descriptors } = await clientSourceOf(endpoints);
  return () => checkClientSchemas(document, descriptors);
}

test('a keyword the client would lose fails, naming the endpoint and where it is', () => {
  expect(() => checkInput({ type: 'object', properties: { x: { if: {} } } })).toThrow(
    'Unsupported JSON Schema keyword "if" in operation "UserCreate" at #/components/schemas/UserCreateInput/properties/x',
  );
  expect(() =>
    checkInput({ type: 'object', properties: { 'a/b': { patternProperties: { '^x': {} } } } }),
  ).toThrow(
    '"patternProperties" in operation "UserCreate" at #/components/schemas/UserCreateInput/properties/a~1b',
  );
  expect(() => checkInput({ type: 'array', items: { dependentSchemas: {}, title: 'T' } })).toThrow(
    '"dependentSchemas" in operation "UserCreate" at #/components/schemas/UserCreateInput/items',
  );
  expect(() => checkInput({ oneOf: [{ type: 'string' }], anyOf: [{ if: {} }] })).toThrow(
    '"if" in operation "UserCreate" at #/components/schemas/UserCreateInput/anyOf/0',
  );
});

test('annotations and `x-` keys pass', () => {
  expect(() =>
    checkInput({
      type: 'object',
      title: 'User',
      description: 'A user',
      examples: [{}],
      'x-internal': true,
      properties: { name: { type: 'string', deprecated: true, $comment: 'Shown' } },
    }),
  ).not.toThrow();
});

test('a type JSON has none of fails', () => {
  expect(() => checkInput({ type: 'object', properties: { x: { type: 'date' } } })).toThrow(
    'Unsupported JSON Schema type "date" in operation "UserCreate" at #/components/schemas/UserCreateInput/properties/x',
  );
});

test('`not` is only `not: {}`', () => {
  expect(() => checkInput({ not: {} })).not.toThrow();
  expect(() => checkInput({ not: { type: 'string' } })).toThrow(
    /"not".*in operation "UserCreate" at #\/components\/schemas\/UserCreateInput$/,
  );
});

test('a $ref is only to a component of the document', () => {
  expect(() => checkInput({ $ref: 'https://example.com/schema' })).toThrow(
    /https:\/\/example\.com\/schema.*"UserCreate"/,
  );
});

test('a $ref to a component the document does not have fails, at that component', async () => {
  expect(() =>
    checkInput({ type: 'object', properties: { owner: { $ref: '#/components/schemas/User' } } }),
  ).toThrow(
    'A $ref to a component the document does not have in operation "UserCreate" at #/components/schemas/User',
  );
  // A client's document without one of the components its operations reach.
  const Address = z.object({ city: z.string() }).meta({ id: 'Address' });
  const { document, descriptors } = await clientSourceOf([
    r.mutation({
      route: '/addresses/save',
      input: z.object({ address: Address }),
      handler: () => null,
    }),
  ]);
  checkClientSchemas(document, descriptors);
  delete document.components!.schemas!.Address;
  expect(() => checkClientSchemas(document, descriptors)).toThrow(
    'at #/components/schemas/Address',
  );
});

test('a keyword that constrains a value only beside a type needs one', () => {
  for (const keyword of [
    'multipleOf',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'minItems',
    'maxItems',
    'minProperties',
    'maxProperties',
  ]) {
    expect(() => checkInput({ type: 'object', properties: { x: { [keyword]: 1 } } })).toThrow(
      `"${keyword}" needs a "type" in operation "UserCreate" at #/components/schemas/UserCreateInput/properties/x`,
    );
  }
  // A length or a pattern is a string's, a bound a number's.
  for (const typeless of [{ minLength: 1 }, { pattern: '^a' }, { maximum: 3 }, {}]) {
    expect(() => checkInput({ type: 'object', properties: { x: typeless } })).not.toThrow();
  }
});

test('a shared schema is checked once, named after the first endpoint that uses it', async () => {
  const Shared = z.object({ a: z.string().meta({ foo: 1 } as never) }).meta({ id: 'Shared' });
  const handler = () => null;
  expect(
    await checking(
      r.mutation({ route: '/first', input: z.object({ shared: Shared }), handler }),
      r.mutation({ route: '/second', input: z.object({ shared: Shared }), handler }),
    ),
  ).toThrow('"foo" in operation "First" at #/components/schemas/Shared/properties/a');
});

test("an operation's parameters and responses are checked where the document has them", async () => {
  const odd = z.string().meta({ if: {} } as never);
  const handler = () => null;
  expect(await checking(r.query({ route: '/q', query: z.object({ term: odd }), handler }))).toThrow(
    '"if" in operation "Q" at #/paths/~1q/post/parameters/0/schema',
  );
  expect(
    await checking(r.query({ route: '/p/:id', path: z.object({ id: odd }), handler })),
  ).toThrow('"if" in operation "P" at #/paths/~1p~1{id}/post/parameters/0/schema');
  expect(
    await checking(
      r.query({ route: '/o', output: z.object({ a: odd }), handler: () => ({ a: '' }) }),
    ),
  ).toThrow('"if" in operation "O" at #/components/schemas/OOutput/properties/a');
});

test("what an endpoint's own decorators add to the app's document is in no client, so it isn't checked", async () => {
  expect(
    await checking(
      r.query({
        route: '/odd',
        decorators: [
          ApiResponse({
            status: 400,
            schema: { type: 'object', properties: { a: { type: 'string', if: {} } } } as never,
          }),
        ],
        handler: () => null,
      }),
    ),
  ).not.toThrow();
});
