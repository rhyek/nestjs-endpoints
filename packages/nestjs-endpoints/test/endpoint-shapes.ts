import { HttpCode } from '@nestjs/common';
import { z } from 'zod';
import { router } from '../src/endpoint-router';

// The shapes of schema an endpoint can have: each a list of endpoints for an app of its own, as the
// specs of what a client prints read them.

// Builds the endpoints, each set up as it is built: the router itself is never loaded.
const r = router();
const h = (() => undefined) as never;

type Tree = { name: string; children?: Tree[] };
const Tree: z.ZodType<Tree> = z
  .lazy(() => z.object({ name: z.string(), children: z.array(Tree).optional() }))
  .meta({ id: 'Tree' });
const Category = z.object({
  name: z.string(),
  get children() {
    return z.array(Category);
  },
});
const Account = z
  .object({
    id: z.number().meta({ readOnly: true }),
    password: z.string().meta({ writeOnly: true }),
    role: z.enum(['admin', 'user']),
  })
  .meta({ id: 'Account' });
const Address = z
  .object({ city: z.string(), country: z.string().default('GT') })
  .meta({ id: 'Address' });
const Money = z.object({ amount: z.number(), currency: z.string() }).meta({ id: 'Money' });
// Ids a JSON pointer escapes in a `$ref`: `/` as `~1` and `~` as `~0`. The first differs between
// input and output, so it has a twin.
const Invoice = z
  .object({ number: z.string(), status: z.string().default('open') })
  .meta({ id: 'billing/Invoice' });
const Draft = z.object({ text: z.string() }).meta({ id: 'notes~Draft' });

/** The endpoints of each shape, for an app of its own. */
export const shapes: Record<string, () => unknown[]> = {
  tuple: () => [
    r.mutation({
      route: '/tuple',
      input: z.object({
        pair: z.tuple([z.string(), z.number()]),
        rest: z.tuple([z.string()], z.number()),
      }),
      output: z.tuple([z.string(), z.number()]),
      handler: h,
    }),
  ],
  recursiveLazyId: () => [
    r.mutation({ route: '/tree', input: Tree as never, output: Tree, handler: h }),
  ],
  recursiveGetter: () => [
    r.mutation({ route: '/category', input: Category, output: Category, handler: h }),
  ],
  readWriteOnlyInline: () => [
    r.mutation({
      route: '/rw',
      input: z.object({
        id: z.number().meta({ readOnly: true }),
        name: z.string(),
        secret: z.string().meta({ writeOnly: true }),
      }),
      output: z.object({
        id: z.number().meta({ readOnly: true }),
        name: z.string(),
        secret: z.string().meta({ writeOnly: true }),
      }),
      handler: h,
    }),
  ],
  readWriteOnlySharedId: () => [
    r.mutation({ route: '/account/save', input: Account, output: Account, handler: h }),
    r.query({ route: '/account/list', output: z.array(Account), handler: h }),
  ],
  nullOutput: () => [r.query({ route: '/nothing', output: z.null(), handler: h })],
  nullableOutput: () => [
    r.query({ route: '/maybe', output: z.object({ a: z.string() }).nullable(), handler: h }),
  ],
  noOutput: () => [r.mutation({ route: '/fire', input: z.object({ a: z.string() }), handler: h })],
  head: () => [
    r.query({
      route: '/exists/:id',
      method: 'head',
      path: z.object({ id: z.string() }),
      handler: h,
    }),
  ],
  discriminatedUnion: () => [
    r.mutation({
      route: '/du',
      input: z.discriminatedUnion('type', [
        z.object({ type: z.literal('card'), number: z.string() }),
        z.object({ type: z.literal('cash') }),
      ]),
      output: z.discriminatedUnion('result', [
        z.object({ result: z.literal('ok'), id: z.number() }),
        z.object({ result: z.literal('declined'), reason: z.enum(['funds', 'fraud']) }),
        z.object({ result: z.literal('error') }),
      ]),
      handler: h,
    }),
  ],
  plainUnions: () => [
    r.mutation({
      route: '/unions',
      input: z.object({
        a: z.union([z.string(), z.number()]),
        b: z.union([z.object({ x: z.string() }), z.object({ y: z.number() })]),
        c: z.string().or(z.null()),
        d: z.union([z.literal('a'), z.literal('b'), z.literal(3)]),
      }),
      output: z.union([z.string(), z.array(z.number())]),
      handler: h,
    }),
  ],
  objects: () => [
    r.mutation({
      route: '/objects',
      input: z.object({
        rec: z.record(z.string(), z.number()),
        recEnum: z.record(z.enum(['a', 'b']), z.boolean()),
        both: z.intersection(z.object({ a: z.string() }), z.object({ b: z.number() })),
        extra: z.object({ a: z.string() }).catchall(z.number()),
        strict: z.strictObject({ a: z.string() }),
        loose: z.looseObject({ a: z.string() }),
        any: z.any(),
        unknown: z.unknown(),
        nested: z.object({ deep: z.object({ deeper: z.array(z.object({ v: z.string() })) }) }),
      }),
      output: z.object({
        rec: z.record(z.string(), z.object({ n: z.number() })),
        any: z.any(),
        unknown: z.unknown(),
      }),
      handler: h,
    }),
  ],
  enums: () => [
    r.mutation({
      route: '/enums/:kind',
      path: z.object({ kind: z.enum(['x', 'y']) }),
      query: z.object({
        sort: z.enum(['asc', 'desc']).optional(),
        flags: z.array(z.enum(['a', 'b'])).optional(),
      }),
      input: z.object({
        status: z.enum(['on', 'off']),
        nested: z.object({ level: z.enum(['low', 'high']).nullable() }),
        list: z.array(z.enum(['p', 'q'])),
      }),
      output: z.object({
        status: z.enum(['on', 'off']),
        num: z.union([z.literal(1), z.literal(2)]),
      }),
      handler: h,
    }),
    r.query({ route: '/enum-root', output: z.enum(['red', 'green']), handler: h }),
  ],
  literals: () => [
    r.mutation({
      route: '/literals',
      input: z.object({ s: z.literal('x'), n: z.literal(3), b: z.literal(true), nul: z.null() }),
      output: z.object({ s: z.literal('x'), n: z.literal(3), b: z.literal(false) }),
      handler: h,
    }),
  ],
  dates: () => [
    r.mutation({
      route: '/dates',
      query: z.object({ since: z.coerce.date().optional() }),
      input: z.object({
        at: z.date(),
        coerced: z.coerce.date(),
        maybe: z.date().nullable(),
        opt: z.date().optional(),
        list: z.array(z.date()),
      }),
      output: z.object({ at: z.date(), maybe: z.date().nullable(), list: z.array(z.date()) }),
      handler: h,
    }),
  ],
  bigint: () => [
    r.mutation({
      route: '/bigint',
      input: z.object({ big: z.bigint().meta({ type: 'string' }) }),
      output: z.object({ big: z.bigint().meta({ type: 'string' }) }),
      handler: h,
    }),
  ],
  optionality: () => [
    r.mutation({
      route: '/optionality',
      input: z.object({
        req: z.string(),
        opt: z.string().optional(),
        nul: z.string().nullable(),
        nullish: z.string().nullish(),
        def: z.string().default('x'),
        defNum: z.number().default(1),
        defArr: z.array(z.string()).default([]),
        defObj: z.object({ a: z.number() }).default({ a: 1 }),
      }),
      output: z.object({
        req: z.string(),
        opt: z.string().optional(),
        nul: z.string().nullable(),
        nullish: z.string().nullish(),
        def: z.string().default('x'),
      }),
      handler: h,
    }),
  ],
  query: () => [
    r.query({
      route: '/search',
      query: z.object({
        q: z.string(),
        page: z.coerce.number().int().default(1),
        tags: z.array(z.string()).optional(),
        filter: z.object({ a: z.string(), b: z.coerce.number() }).optional(),
        flag: z.coerce.boolean().optional(),
      }),
      output: z.array(z.object({ id: z.number() })),
      handler: h,
    }),
    r.query({
      route: '/filters',
      query: z.object({ q: z.string() }).meta({ id: 'Filters' }),
      output: z.string(),
      handler: h,
    }),
  ],
  pathParams: () => [
    r.query({
      route: '/orgs/:orgId/users/:userId',
      path: z.object({ orgId: z.uuid(), userId: z.coerce.number() }),
      output: z.object({ ok: z.boolean() }),
      handler: h,
    }),
    r.mutation({ route: '/untyped/:slug/go', input: z.object({ a: z.string() }), handler: h }),
  ],
  sharedTwin: () => [
    r.mutation({ route: '/addr/save', input: z.object({ address: Address }), handler: h }),
    r.query({
      route: '/addr/get',
      output: z.object({ address: Address, others: z.array(Address) }),
      handler: h,
    }),
  ],
  sharedNoTwin: () => [
    r.mutation({
      route: '/money/pay',
      input: z.object({ price: Money }),
      output: z.object({ charged: Money }),
      handler: h,
    }),
    r.query({ route: '/money/total', output: Money, handler: h }),
  ],
  escapedIds: () => [
    r.mutation({
      route: '/invoice/save',
      input: z.object({ invoice: Invoice, draft: Draft }),
      output: z.object({ invoice: Invoice, drafts: z.array(Draft) }),
      handler: h,
    }),
    r.query({ route: '/draft/get', output: Draft, handler: h }),
  ],
  annotations: () => [
    r.mutation({
      route: '/annotated',
      summary: 'Annotated things',
      input: z
        .object({
          name: z.string().meta({ description: 'The name', examples: ['Ada', 'Bob'] }),
          old: z.string().optional().meta({ deprecated: true }),
          titled: z.number().meta({ title: 'A number', description: 'With a title' }),
        })
        .meta({ description: 'The whole input' }),
      output: z
        .object({ ok: z.boolean().describe('Whether it worked') })
        .describe('The whole output'),
      handler: h,
    }),
  ],
  transforms: () => [
    r.mutation({
      route: '/transforms',
      input: z.object({
        trimmed: z.string().trim(),
        upper: z.string().transform((s) => s.toUpperCase()),
        piped: z.string().pipe(z.coerce.number()),
        pre: z.preprocess((v) => v, z.number()),
      }),
      output: z.object({ n: z.number() }),
      handler: h,
    }),
  ],
  formats: () => [
    r.mutation({
      route: '/formats',
      input: z.object({
        email: z.email(),
        uuid: z.uuid(),
        url: z.url(),
        int: z.int(),
        tpl: z.templateLiteral(['id_', z.number()]),
        bounded: z.number().min(1).max(10),
        multiple: z.number().multipleOf(5),
        gt: z.number().gt(0).lt(5),
        len: z.string().min(2).max(8),
        re: z.string().regex(/^a+$/),
        arr: z.array(z.string()).min(1).max(3),
        nonempty: z.array(z.number()).nonempty(),
        int32: z.int32(),
        b64: z.base64(),
        iso: z.iso.datetime(),
        isoDate: z.iso.date(),
      }),
      output: z.object({ email: z.email(), int: z.int(), iso: z.iso.datetime() }),
      handler: h,
    }),
  ],
  rootOutputs: () => [
    r.query({ route: '/root/string', output: z.string(), handler: h }),
    r.query({ route: '/root/number', output: z.number(), handler: h }),
    r.query({ route: '/root/boolean', output: z.boolean(), handler: h }),
    r.query({ route: '/root/array', output: z.array(z.object({ id: z.number() })), handler: h }),
    r.query({ route: '/root/record', output: z.record(z.string(), z.number()), handler: h }),
    r.query({ route: '/root/date', output: z.date(), handler: h }),
  ],
  methods: () => [
    r.query({
      route: '/m/get',
      method: 'get',
      query: z.object({ a: z.string() }),
      output: z.string(),
      handler: h,
    }),
    r.mutation({
      route: '/m/put',
      method: 'put',
      input: z.object({ a: z.string() }),
      output: z.string(),
      handler: h,
    }),
    r.mutation({
      route: '/m/patch',
      method: 'patch',
      input: z.object({ a: z.string() }),
      handler: h,
    }),
    r.mutation({ route: '/m/delete', method: 'delete', handler: h }),
    r.query({ route: '/m/options', method: 'options', handler: h }),
  ],
  file: () => [r.mutation({ route: '/upload', input: z.object({ file: z.file() }), handler: h })],
  // Success statuses other than `200`: one with a body, one without.
  successStatuses: () => [
    r.mutation({
      route: '/made',
      input: z.object({ a: z.string() }),
      output: z.object({ id: z.number() }),
      decorators: [HttpCode(201)],
      handler: h,
    }),
    r.mutation({
      route: '/gone',
      input: z.object({ a: z.string() }),
      decorators: [HttpCode(204)],
      handler: h,
    }),
  ],
  // Headers of every kind of single value: nullable, a union, and a shared enum.
  headers: () => [
    r.query({
      route: '/plans',
      headers: z.object({
        'x-nullable': z.string().nullable(),
        'x-union': z.union([z.coerce.number(), z.literal('all')]),
        'x-plan': z.enum(['free', 'paid']).meta({ id: 'Plan' }),
        'x-optional': z.coerce.number().int().optional(),
      }),
      output: z.object({ ok: z.boolean() }),
      handler: h,
    }),
  ],
  // Shared schemas named as each type of an operation below would be: the operation's type is
  // a type of its own, under another name.
  collidingNames: () => {
    const named = (id: string) => z.object({ [`of${id}`]: z.string() }).meta({ id });
    const ids = ['MemoRequestBody', 'DigestResponseBody', 'ScopeHeaders', 'ProbeOutput'];
    return [
      r.query({
        route: '/names',
        output: z.object(Object.fromEntries(ids.map((id) => [id, named(id)]))),
        handler: h,
      }),
      // A body without a read-only property of its input.
      r.mutation({
        route: '/memo',
        input: z.object({ id: z.number().meta({ readOnly: true }), text: z.string() }),
        handler: h,
      }),
      // A response without a write-only property of its output.
      r.query({
        route: '/digest',
        output: z.object({ id: z.number(), secret: z.string().meta({ writeOnly: true }) }),
        handler: h,
      }),
      // Header parameters.
      r.query({ route: '/scope', headers: z.object({ 'x-scope': z.string() }), handler: h }),
      // A success response with no body.
      r.query({ route: '/probe', method: 'head', handler: h }),
    ];
  },
};
