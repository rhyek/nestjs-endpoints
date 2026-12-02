import { HttpCode, Module, StreamableFile } from '@nestjs/common';
import request from 'supertest';
import { z } from 'zod';
import api from './api';
import { appWith } from './app-with';

// What each kind of value a handler returns is sent as, on every adapter.
const results: Record<string, { handler: () => unknown; type: RegExp; text: string }> = {
  object: { handler: () => ({ a: 1 }), type: /^application\/json\b/, text: '{"a":1}' },
  array: { handler: () => [1, 2], type: /^application\/json\b/, text: '[1,2]' },
  null: { handler: () => null, type: /^application\/json\b/, text: 'null' },
  number: { handler: () => 42, type: /^application\/json\b/, text: '42' },
  boolean: { handler: () => true, type: /^application\/json\b/, text: 'true' },
  date: {
    handler: () => new Date(0),
    type: /^application\/json\b/,
    text: '"1970-01-01T00:00:00.000Z"',
  },
  string: { handler: () => 'hi', type: /^text\//, text: 'hi' },
  // A stream keeps the content type it is given.
  stream: {
    handler: () => new StreamableFile(Buffer.from('bytes'), { type: 'text/plain' }),
    type: /^text\/plain\b/,
    text: 'bytes',
  },
  promise: { handler: async () => ({ a: 2 }), type: /^application\/json\b/, text: '{"a":2}' },
  // Not a native promise: unwrapped all the same.
  thenable: {
    // eslint-disable-next-line unicorn/no-thenable -- the case under test
    handler: () => ({ then: (resolve: (value: unknown) => void) => resolve({ a: 3 }) }),
    type: /^application\/json\b/,
    text: '{"a":3}',
  },
};

@Module({
  controllers: [
    ...Object.entries(results).map(([name, { handler }]) =>
      api.query({ method: 'get', route: `results/${name}`, handler }),
    ),
    api.query({
      method: 'get',
      route: 'results/thenable-output',
      output: z.object({ a: z.number() }),
      handler: () =>
        // eslint-disable-next-line unicorn/no-thenable -- the case under test
        ({ then: (resolve: (value: unknown) => void) => resolve({ a: 4, extra: true }) }) as any,
    }),
  ],
})
class ResultsModule {}

test('a handler result is sent as JSON unless it is a string', async () => {
  const { app } = await appWith([ResultsModule]);
  try {
    const req = request(app.getHttpServer());
    for (const [name, { type, text }] of Object.entries(results)) {
      const resp = await req.get(`/results/${name}`).expect(200).expect('Content-Type', type);
      expect(resp.text, name).toBe(text);
    }
    // The output schema parses what a thenable resolves to.
    const resp = await req.get('/results/thenable-output').expect(200);
    expect(resp.text).toBe('{"a":4}');
  } finally {
    await app.close();
  }
});

// A response with no body has none for a handler's value to be: the request fails, where the
// value would otherwise be dropped without a word. The casts stand for handlers the compiler
// did not check.
@Module({
  controllers: [
    api.query({ method: 'head', route: 'no-body/head', handler: () => undefined }),
    api.query({
      method: 'head',
      route: 'no-body/head-value',
      handler: (() => ({ found: true })) as never,
    }),
    api.mutation({
      route: 'no-body/empty',
      decorators: [HttpCode(204)],
      handler: () => undefined,
    }),
    api.mutation({
      route: 'no-body/empty-value',
      decorators: [HttpCode(204)],
      handler: () => ({ deleted: true }),
    }),
  ],
})
class NoBodyModule {}

test('a handler that returns a value for a response with no body fails the request, and one that returns nothing does not', async () => {
  const logged: string[] = [];
  const logger = {
    log() {},
    warn() {},
    error: (...args: unknown[]) => void logged.push(args.map(String).join(' ')),
  };
  const { app } = await appWith([NoBodyModule], { options: { logger } });
  try {
    const req = request(app.getHttpServer());
    await req.head('/no-body/head').expect(200);
    await req.post('/no-body/empty').expect(204);
    expect(logged).toEqual([]);

    await req.head('/no-body/head-value').expect(500);
    expect(logged.join('\n')).toContain(
      'its handler returned a value, and a HEAD response has no body',
    );
    logged.length = 0;
    const refused = await req.post('/no-body/empty-value').expect(500);
    expect(refused.body).toEqual({ statusCode: 500, message: 'Internal server error' });
    expect(logged.join('\n')).toContain(
      'its handler returned a value, and a response of status 204 has no body',
    );
  } finally {
    await app.close();
  }
});
