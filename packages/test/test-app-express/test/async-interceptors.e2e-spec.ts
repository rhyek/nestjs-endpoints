import {
  type ArgumentMetadata,
  type CallHandler,
  Controller,
  HttpCode,
  type INestApplication,
  Injectable,
  Module,
  type NestInterceptor,
  type PipeTransform,
  Post,
  Scope,
  UseInterceptors,
} from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { map } from 'rxjs';
import request from 'supertest';
import { BooksService, Visit } from '../src/ledger/books';
import { Hollow } from '../src/ledger/hollow/hollow';
import ledgerRouter from '../src/ledger/router';
import said from '../src/ledger/said.endpoint';
import { flow, forget, given, last, nest } from '../src/ledger/seen';
import { appWith, namesFirst } from './app-with';

// `ledger/` is a tree of routers with async interceptors, functions of a router's
// `interceptors` that run around the rest of a request: `ledger`, its subrouter `$ledgerId`, and under that
// one `entries/$entryId` and `scoped`. The `x-case` header picks what the ledger router's does.

/** Runs `requests`, and resolves to the promise rejections no one handled meanwhile. */
async function unhandledDuring(requests: () => Promise<unknown>): Promise<unknown[]> {
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', note);
  try {
    await requests();
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    process.off('unhandledRejection', note);
  }
  return unhandled;
}

/** A plain NestJS controller with the interceptor of `ledger/hollow`: what NestJS answers. */
@Controller('hollow-vanilla')
@UseInterceptors(Hollow)
class HollowController {
  @Post()
  @HttpCode(200)
  view() {
    return {};
  }
}

@Module({ controllers: [HollowController] })
class HollowModule {}

describe("a router's async interceptors", () => {
  let app: INestApplication;
  // The errors the app logs: those of no HTTP exception.
  const logged: string[] = [];
  const logger = {
    log() {},
    warn() {},
    error: (...args: unknown[]) => void logged.push(args.map(String).join(' ')),
  };
  beforeAll(async () => {
    // `mapped/` is a name beside `$ledgerId/`: Express then answers with it first.
    ({ app } = await appWith([ledgerRouter, HollowModule], {
      options: { logger, ...namesFirst },
    }));
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    forget();
    logged.length = 0;
  });

  const post = (url: string, kind?: string) => {
    const sent = request(app.getHttpServer()).post(url);
    return kind ? sent.set('x-case', kind) : sent;
  };
  const from = (router: string) => given.filter((context) => context.router === router);

  describe('around the rest of a request', () => {
    test('runs before and after it, and next() resolves to what the endpoint sends', async () => {
      const response = await post('/ledger/said').expect(200);
      expect(response.body).toEqual({ said: 'hi' });
      expect(flow).toEqual(['before', 'after {"said":"hi"}']);
    });

    test('sets a header after next(), before the response is sent', async () => {
      const response = await post('/ledger/said').expect(200);
      expect(response.headers['x-after']).toBe('set');
    });

    test("catches the handler's error, which stays the request's", async () => {
      const response = await post('/ledger/boom', 'swallow').expect(409);
      expect(response.body.message).toBe('boom');
      expect(flow).toEqual(['before', 'handler', 'caught boom']);
    });

    test("catches the refusal of the endpoint's input", async () => {
      await post('/ledger/strict').send({ amount: 'much' }).expect(400);
      expect(flow).toEqual(['before', 'caught Validation failed']);
    });

    test('replaces an error by throwing another', async () => {
      await post('/ledger/boom', 'replace').expect(410);
    });

    test('fails a request it does not pass on, which the handler never has, with an error that names its router', async () => {
      await post('/ledger/boom', 'no-next').expect(500);
      expect(flow).toEqual([]);
      expect(logged.join('\n')).toContain(
        'src/ledger/router.ts: an async interceptor of its `interceptors` returned nothing without calling `next()`',
      );
    });

    test('is refused a second next(), and the handler runs once', async () => {
      await post('/ledger/boom', 'twice').expect(409);
      expect(flow).toEqual(['handler']);
      await post('/ledger/said', 'twice').expect(500);
      expect(logged.join('\n')).toContain(
        'src/ledger/router.ts: an async interceptor of its `interceptors` called `next()` twice',
      );
    });

    test("catches what an interceptor of a router under it throws, which stays the request's", async () => {
      const response = await post('/ledger/failing/view').expect(418);
      expect(response.body.message).toBe('interceptor');
      expect(flow).toEqual(['before', 'caught interceptor']);
    });

    test('fails as NestJS does where the rest of the request ends with no value', async () => {
      const ofNest = await request(app.getHttpServer()).post('/hollow-vanilla');
      const response = await post('/ledger/hollow/view');
      expect(ofNest.status).toBe(500);
      expect([response.status, response.body]).toEqual([ofNest.status, ofNest.body]);
      expect(flow).toEqual(['before', expect.stringMatching(/^caught /)]);
    });

    test("sets the response's status after next(), and has one it sets before replaced by the endpoint's", async () => {
      const after = await post('/ledger/said', 'status-after').expect(202);
      expect(after.body).toEqual({ said: 'hi' });
      await post('/ledger/said', 'status-before').expect(200);
    });

    test('replaces the response with what it returns: an object, sent as JSON', async () => {
      const response = await post('/ledger/said', 'replace-object').expect(200);
      expect(response.body).toEqual({ replaced: true });
      expect(response.headers['content-type']).toMatch(/^application\/json/);
    });

    test('replaces the response with a string, sent as text', async () => {
      const response = await post('/ledger/said', 'replace-text').expect(200);
      expect(response.text).toBe('replaced');
      expect(response.headers['content-type']).toMatch(/^text\//);
    });

    test('replaces the response with null, sent as the JSON null', async () => {
      const response = await post('/ledger/said', 'replace-null').expect(200);
      expect(response.text).toBe('null');
      expect(response.headers['content-type']).toMatch(/^application\/json/);
    });

    test("leaves the response the endpoint's where it returns what next() resolved to", async () => {
      const said = await post('/ledger/said', 'pass-on').expect(200);
      expect(said.body).toEqual({ said: 'hi' });
      const nothing = await post('/ledger/nothing', 'pass-on').expect(200);
      expect(nothing.text).toBe('null');
      await post('/ledger/empty', 'pass-on').expect(204);
    });

    test('maps the response, as an interceptor of NestJS does', async () => {
      const response = await post('/ledger/said', 'wrap').expect(200);
      expect(response.body).toEqual({ wrapped: { said: 'hi' } });
    });

    test('answers without the rest of the request where it returns without calling next()', async () => {
      const response = await post('/ledger/boom', 'cached').expect(200);
      expect(response.body).toEqual({ cached: true });
      // The handler, which throws, never ran.
      expect(flow).toEqual([]);
    });

    test('answers in place of an error it catches by returning a value, and not by returning nothing', async () => {
      const recovered = await post('/ledger/boom', 'recover').expect(200);
      expect(recovered.body).toEqual({ recovered: true });
      await post('/ledger/boom', 'swallow').expect(409);
    });

    test("answers with the endpoint's success status, where it replaces the answer or the handler never runs", async () => {
      const replaced = await post('/ledger/created', 'replace-object').expect(201);
      expect(replaced.body).toEqual({ replaced: true });
      await post('/ledger/created', 'cached').expect(201);
    });

    test('passes the answer on where it returns what next() resolved to, though an interceptor inside mapped it', async () => {
      // A 204 whose own interceptor maps its nothing: no value of a function's own, so no body.
      await post('/ledger/mapped-empty').expect(204);
      await post('/ledger/mapped-empty', 'pass-on').expect(204);
    });

    test('replaces the response with a StreamableFile, sent with its own content type', async () => {
      const response = await post('/ledger/said', 'replace-stream').expect(200);
      expect(response.text).toBe('bytes');
      expect(response.headers['content-type']).toMatch(/^text\/plain/);
    });

    test('keeps a status it sets where it answers without the rest of the request', async () => {
      const response = await post('/ledger/said', 'status-cached').expect(202);
      expect(response.body).toEqual({ cached: true });
    });

    test('is refused a next() it calls after it returned, which runs nothing', async () => {
      const unhandled = await unhandledDuring(async () => {
        await post('/ledger/boom', 'late').expect(500);
        const cached = await post('/ledger/boom', 'cached-late').expect(200);
        expect(cached.body).toEqual({ cached: true });
      });
      expect(unhandled).toEqual([]);
      // The handler, which notes it ran, never did.
      expect(flow).toEqual([]);
    });

    test("is given by next() the text an async interceptor inside answers in place of the endpoint's null", async () => {
      await post('/ledger/texted/view').expect(200);
      expect(flow).toEqual(['before', 'after "null"']);
    });

    test("catches the refusal of the endpoint's query and of its headers", async () => {
      await post('/ledger/queried?n=one').set('x-n', '1').expect(400);
      expect(flow).toEqual(['before', 'caught Validation failed']);
      forget();
      await post('/ledger/queried?n=1').set('x-n', 'one').expect(400);
      expect(flow).toEqual(['before', 'caught Validation failed']);
      forget();
      const response = await post('/ledger/queried?n=1').set('x-n', '2').expect(200);
      expect(response.body).toEqual({ n: 1, header: 2 });
    });

    test("is not held to the endpoint's output: what it returns is sent as it is", async () => {
      // `shaped` has an `output` that strips and changes what the handler returns.
      const response = await post('/ledger/shaped', 'replace-object').expect(200);
      expect(response.body).toEqual({ replaced: true });
    });

    test('fails a request whose response has no body where it returns a value', async () => {
      await post('/ledger/empty', 'replace-object').expect(500);
      expect(logged.join('\n')).toContain(
        'src/ledger/router.ts: an async interceptor of its `interceptors` returned a value for',
      );
      logged.length = 0;
      await request(app.getHttpServer())
        .head('/ledger/ping')
        .set('x-case', 'replace-object')
        .expect(500);
      expect(logged.join('\n')).toContain('whose response has no body. Return nothing.');
    });

    test('gives a NestJS interceptor of its list its replacement, and is given what that one maps', async () => {
      const response = await post('/ledger/layered/view').expect(200);
      expect(response.body).toEqual({ class: { inner: true } });
      expect(flow).toEqual([
        'before',
        'inner got {"handled":true}',
        'outer got {"class":{"inner":true}}',
        'after {"class":{"inner":true}}',
      ]);
    });

    test('runs with the NestJS interceptors of its list, in the order it lists them, and back in reverse', async () => {
      await post('/ledger/mixed/view').expect(200);
      expect(flow).toEqual([
        'before',
        'first before',
        'class before',
        'last before',
        'handler',
        'last after',
        'class after',
        'first after',
        expect.stringMatching(/^after /),
      ]);
    });

    test('is refused a second next() it does not await, whatever the rest of the request did', async () => {
      const unhandled = await unhandledDuring(() =>
        post('/ledger/boom', 'twice-unawaited').expect(500),
      );
      expect(unhandled).toEqual([]);
      expect(logged.join('\n')).toContain('called `next()` twice');
    });

    test('is refused a second next() it does not await either, and the request fails', async () => {
      const unhandled = await unhandledDuring(() =>
        post('/ledger/said', 'twice-unawaited').expect(500),
      );
      expect(unhandled).toEqual([]);
    });

    test("that does not await next(), and throws nothing, leaves the request the endpoint's", async () => {
      const unhandled = await unhandledDuring(async () => {
        const failed = await post('/ledger/boom', 'unawaited').expect(409);
        expect(failed.body.message).toBe('boom');
        const answered = await post('/ledger/said', 'unawaited').expect(200);
        expect(answered.body).toEqual({ said: 'hi' });
      });
      expect(unhandled).toEqual([]);
    });

    test('that is not async and throws, fails the request with what it throws', async () => {
      const response = await post('/ledger/said', 'sync-throw').expect(403);
      expect(response.body.message).toBe('sync');
      expect(flow).toEqual(['before', 'caught sync']);
    });

    test('that throws without awaiting next(), fails the request with its own error, once the rest has ended', async () => {
      const unhandled = await unhandledDuring(async () => {
        const response = await post('/ledger/boom', 'detached').expect(403);
        expect(response.body.message).toBe('detached');
        // The handler had ended by the time the request was answered.
        expect(flow).toEqual(['handler']);
      });
      expect(unhandled).toEqual([]);
    });

    test('runs the rest of the request in the AsyncLocalStorage scope it calls next() in', async () => {
      const inScope = await post('/ledger/scope', 'scope').expect(200);
      expect(inScope.body).toEqual({ from: 'middleware' });
      const outside = await post('/ledger/scope').expect(200);
      expect(outside.body).toEqual({ from: null });
    });

    test('is given null by next() for an endpoint that answers null, which is sent as JSON', async () => {
      const response = await post('/ledger/nothing').expect(200);
      expect(response.headers['content-type']).toMatch(/application\/json/);
      expect(response.text).toBe('null');
      expect(flow).toEqual(['before', 'after null']);
      forget();
      // The text `null` is a string, to the function too.
      await post('/ledger/text').expect(200);
      expect(flow).toEqual(['before', 'after "null"']);
    });

    test("is given by next() what the endpoint's output made of the handler's result", async () => {
      const response = await post('/ledger/shaped').expect(200);
      expect(response.body).toEqual({ id: 1, code: 'ABC' });
      expect(flow).toEqual(['before', 'after {"id":1,"code":"ABC"}']);
    });

    test("is given by next() the error of a result the endpoint's output refuses", async () => {
      await post('/ledger/broken').expect(500);
      expect(flow).toEqual(['before', 'caught Internal Server Error']);
    });

    test('is given by next() what the interceptors of its router and its endpoint made of the result', async () => {
      const response = await post('/ledger/mapped/view').expect(200);
      const mapped = { router: { endpoint: { said: 'hi' } } };
      expect(response.body).toEqual(mapped);
      expect(flow).toEqual(['before', `after ${JSON.stringify(mapped)}`]);
    });

    test('is given undefined by next() for a HEAD endpoint, and the body by a HEAD request for a GET endpoint', async () => {
      await request(app.getHttpServer()).head('/ledger/ping').expect(200);
      expect(flow).toEqual(['before', 'after undefined']);
    });

    test('is given undefined by next() for a response with no body', async () => {
      await post('/ledger/empty').expect(204);
      expect(flow).toEqual(['before', 'after undefined']);
      forget();
      await request(app.getHttpServer()).head('/ledger/count').expect(200);
      expect(flow).toEqual(['before', 'after {"count":3}']);
    });
  });

  describe('is given what its router gives its endpoints', () => {
    const view = () =>
      post('/ledger/7/view').set('x-tenant', 'acme').set('x-page', '3').expect(200);

    test('its providers and its request values, as the handler has them', async () => {
      const response = await view();
      expect(from('ledger')).toEqual([
        {
          router: 'ledger',
          books: 'books',
          tenant: 'acme',
          // Of the handler of the endpoint the request is for, which the function is not.
          role: 'reader',
          // A number: the pipe its decorator was given made it one.
          page: 3,
          sameRequest: true,
          hasPath: false,
        },
      ]);
      expect(response.body).toEqual({
        ledger: 7,
        books: 'other books',
        tenant: 'acme',
        role: 'reader',
        page: 3,
        // The request the function was given is the one the endpoint is.
        sameRequest: true,
      });
    });

    test('a request value its decorator reads as undefined is undefined, as the handler has it', async () => {
      await post('/ledger/said').expect(200);
      expect(from('ledger')[0]).toHaveProperty('tenant', undefined);
      expect(from('ledger')[0]).toHaveProperty('page', undefined);
    });

    test("each router's has its own router's: a key a subrouter gives again is the subrouter's there", async () => {
      await view();
      expect(from('ledger')[0]).toMatchObject({ books: 'books', hasPath: false });
      expect(from('one')).toEqual([
        expect.objectContaining({ router: 'one', books: 'other books', path: { ledgerId: 7 } }),
      ]);
      expect(flow).toEqual([
        'before',
        'one 7 before',
        'one 7 after',
        expect.stringMatching(/^after /),
      ]);
    });

    test('several of one router run in the order it lists them, inside those of the routers above, and back in reverse', async () => {
      await post('/ledger/7/pair/view').expect(200);
      expect(flow).toEqual([
        'before',
        'one 7 before',
        'first before',
        'second before',
        'second after',
        'first after',
        'one 7 after',
        expect.stringMatching(/^after /),
      ]);
    });

    test('a provider a subrouter lists again is another instance for that subrouter, and the router above keeps its own', async () => {
      const response = await post('/ledger/7/pair/view').expect(200);
      const [ofOne] = from('one');
      const [ofPair] = from('pair');
      expect(ofPair!.instance).toBe(response.body.instance);
      expect(ofOne!.instance).not.toBe(ofPair!.instance);
    });

    test("a pipe a decorator of NestJS's own was given is applied, and its refusal is the request's", async () => {
      await post('/ledger/7/view?limit=5').expect(200);
      expect(from('one')[0]).toMatchObject({ limit: 5 });
      forget();
      await post('/ledger/7/view?limit=five').expect(400);
      expect(from('one')).toEqual([]);
    });

    test('a decorator that throws as it is read refuses the request, and leaves no rejection of another unhandled', async () => {
      const unhandled = await unhandledDuring(async () => {
        const response = await post('/ledger/7/view?limit=five').set('x-deny', 'yes');
        expect([400, 401]).toContain(response.status);
        expect(from('one')).toEqual([]);
      });
      expect(unhandled).toEqual([]);
    });

    test('has the path and the request values of the routers above its own, as well as their providers', async () => {
      await post('/ledger/7/pair/view').set('x-tenant', 'acme').expect(200);
      expect(from('pair')[0]).toMatchObject({ ledger: 7, tenant: 'acme' });
    });

    test('is given a request value as it is where it runs: not yet before the interceptor that provides it, and after it', async () => {
      const response = await post('/ledger/stamped/view').expect(200);
      expect(response.body).toEqual({ stamp: 'stamped' });
      // Listed before the interceptor that provides it, and after it.
      expect(from('stamped')).toEqual([
        { router: 'stamped', before: true, stamp: undefined },
        { router: 'stamped', before: false, stamp: 'stamped' },
      ]);
    });

    test('is given a request value no pipe of the handler has changed, which the handler has changed', async () => {
      const response = await post('/ledger/piped').set('x-tenant', 'acme').expect(200);
      expect(response.body).toEqual({ tenant: 'handler(acme)' });
      expect(from('ledger')[0]).toMatchObject({ tenant: 'acme' });
    });

    test("of an endpoint, is given what its handler is given: its routers' context under its own", async () => {
      await post('/ledger/7/own').set('x-tenant', 'acme').expect(200);
      expect(from('own')).toEqual([
        {
          router: 'own',
          path: { ledgerId: 7 },
          // The key its router gives again, as its router gives it; its own key, its own.
          books: 'other books',
          shelf: 'books',
          tenant: 'acme',
          own: undefined,
        },
      ]);
    });

    test('of an endpoint, runs inside the async interceptors of its routers, around its handler', async () => {
      await post('/ledger/7/own').expect(200);
      expect(flow).toEqual([
        'before',
        'one 7 before',
        'own before',
        'handler',
        'own after',
        'one 7 after',
        'after {"ledger":7}',
      ]);
    });

    test("of an endpoint, replaces its answer, which its routers' async interceptors are given", async () => {
      const replaced = await post('/ledger/7/own').set('x-own', 'replace').expect(200);
      expect(replaced.body).toEqual({ replaced: { ledger: 7 } });
      expect(flow.at(-1)).toBe('after {"replaced":{"ledger":7}}');
      forget();
      const cached = await post('/ledger/7/own').set('x-own', 'cached').expect(200);
      expect(cached.body).toEqual({ cached: 'by the endpoint' });
      // The handler never ran; the routers' did, around the endpoint's.
      expect(flow).toEqual([
        'before',
        'one 7 before',
        'one 7 after',
        'after {"cached":"by the endpoint"}',
      ]);
    });

    test('of an endpoint whose path is no plain object, is given the path as its schema makes it', async () => {
      const response = await post('/ledger/coded/abc').expect(200);
      expect(response.body).toEqual({ upper: 'ABC' });
      expect(from('coded')).toEqual([{ router: 'coded', path: { upper: 'ABC' } }]);
    });

    test('of an endpoint, refuses a path its schema refuses, as the handler would, before it runs', async () => {
      await post('/ledger/7.5/own').expect(400);
      expect(from('own')).toEqual([]);
    });

    test('a strict path of its router is not refused a parameter of a folder below', async () => {
      const response = await post('/ledger/7/entries/3/view').expect(200);
      expect(response.body).toEqual({ ledgerId: 7, entryId: 3 });
      expect(from('one')[0]!.path).toEqual({ ledgerId: 7 });
    });

    test('a path its router refuses is a 400, and it does not run', async () => {
      await post('/ledger/abc/view').expect(400);
      expect(from('one')).toEqual([]);
      // The router above has no path: its own ran, and saw the refusal.
      expect(flow).toEqual(['before', 'caught Validation failed']);
    });

    test("an endpoint its router's `exclude` names is left out of the router's middleware, and not of its async interceptors", async () => {
      await post('/ledger/7/view').expect(200);
      expect(nest).toEqual(['one']);
      forget();
      const response = await post('/ledger/7/skipped').expect(200);
      expect(response.body).toEqual({ ledger: 7 });
      expect(nest).toEqual([]);
      expect(flow).toEqual(['before', 'one 7 before', 'one 7 after', 'after {"ledger":7}']);
    });

    test('a pipe of a request value refuses a request as it would for a handler', async () => {
      await post('/ledger/7/view').set('x-page', 'abc').expect(400);
      expect(given).toEqual([]);
    });

    test('requests that overlap each have their own', async () => {
      await Promise.all([post('/ledger/1/slow').expect(200), post('/ledger/2/slow').expect(200)]);
      expect(from('one').map(({ path }) => path)).toEqual(
        expect.arrayContaining([{ ledgerId: 1 }, { ledgerId: 2 }]),
      );
      for (const id of [1, 2]) {
        expect(flow.indexOf(`one ${id} before`)).toBeGreaterThan(-1);
        expect(flow.indexOf(`one ${id} after`)).toBeGreaterThan(flow.indexOf(`one ${id} before`));
      }
      // Both had begun before either ended.
      expect(Math.max(flow.indexOf('one 1 before'), flow.indexOf('one 2 before'))).toBeLessThan(
        Math.min(flow.indexOf('one 1 after'), flow.indexOf('one 2 after')),
      );
    });

    test("a provider NestJS makes for each request is the request's own, as the endpoint has it", async () => {
      const made = Visit.made;
      const first = await post('/ledger/7/scoped/view').expect(200);
      const second = await post('/ledger/7/scoped/view').expect(200);
      expect(Visit.made).toBe(made + 2);
      expect(from('scoped').map(({ visit }) => visit)).toEqual([made + 1, made + 2]);
      expect([first.body, second.body]).toEqual([{ visit: made + 1 }, { visit: made + 2 }]);
    });
  });
});

// Makes capitals of what a decorator of one's own reads, and notes all it is given.
const piped: unknown[] = [];
const capitals: PipeTransform = {
  transform(value: unknown, { type }: ArgumentMetadata) {
    piped.push(value);
    return type === 'custom' && typeof value === 'string' ? value.toUpperCase() : value;
  },
};

@Module({ providers: [{ provide: APP_PIPE, useValue: capitals }] })
class CapitalsModule {}

describe.each([
  ['app.useGlobalPipes()', [], (app: INestApplication) => void app.useGlobalPipes(capitals)],
  ['APP_PIPE', [CapitalsModule], () => {}],
] as const)(
  "a router's async interceptors, in an app with a global pipe given with %s",
  (_, modules, configure) => {
    let app: INestApplication;
    beforeAll(async () => {
      ({ app } = await appWith([ledgerRouter, ...modules], { configure }));
    });
    afterAll(async () => {
      await app?.close();
    });
    beforeEach(() => {
      forget();
      piped.length = 0;
    });

    test('is given a request value the pipe has made, as the handler is, and the pipe is given no more than for a handler', async () => {
      const response = await request(app.getHttpServer())
        .post('/ledger/7/view')
        .set('x-tenant', 'acme')
        .set('x-page', '3')
        .expect(200);
      const [ofLedger] = given.filter(({ router }) => router === 'ledger');
      expect(ofLedger).toMatchObject({
        tenant: 'ACME',
        role: 'READER',
        page: 3,
        sameRequest: true,
      });
      expect(response.body).toMatchObject({ tenant: 'ACME', role: 'READER', page: 3 });
      // NestJS gives a pipe no request: `@Req()` is not a part of one it applies pipes to.
      expect(piped).toContain('acme');
      expect(piped).not.toContain(last.request);
      expect(last.request).toBeDefined();
    });
  },
);

/** Notes as it passes, and wraps what passes it on the way back. */
@Injectable()
class Global implements NestInterceptor {
  intercept(_context: unknown, next: CallHandler) {
    flow.push('global before');
    return next.handle().pipe(
      map((result: unknown) => {
        flow.push('global after');
        return { global: result };
      }),
    );
  }
}

@Module({ providers: [{ provide: APP_INTERCEPTOR, useClass: Global }] })
class GlobalModule {}

describe.each([
  [
    'app.useGlobalInterceptors()',
    [],
    (app: INestApplication) => void app.useGlobalInterceptors(new Global()),
  ],
  ['APP_INTERCEPTOR', [GlobalModule], () => {}],
] as const)(
  "a router's async interceptors, in an app with a global interceptor given with %s",
  (_, modules, configure) => {
    let app: INestApplication;
    beforeAll(async () => {
      ({ app } = await appWith([ledgerRouter, ...modules], { configure }));
    });
    afterAll(async () => {
      await app?.close();
    });
    beforeEach(forget);

    test('runs inside it: next() is given the result before the global interceptor maps it', async () => {
      const response = await request(app.getHttpServer()).post('/ledger/said').expect(200);
      expect(response.body).toEqual({ global: { said: 'hi' } });
      expect(flow).toEqual(['global before', 'before', 'after {"said":"hi"}', 'global after']);
    });
  },
);

/** Marks the tenant, and is made for each request. */
@Injectable({ scope: Scope.REQUEST })
class ScopedMark implements PipeTransform {
  transform(value: unknown) {
    return value === 'acme' ? 'scoped(acme)' : value;
  }
}

@Module({ providers: [{ provide: APP_PIPE, scope: Scope.REQUEST, useClass: ScopedMark }] })
class ScopedPipeModule {}

describe("a router's async interceptors, in an app with a global pipe NestJS makes for each request", () => {
  let app: INestApplication;
  beforeAll(async () => {
    ({ app } = await appWith([ledgerRouter, ScopedPipeModule]));
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(forget);

  // A limit: the handler's value has passed the pipe, and the function's has not.
  test('is given a request value that pipe has not changed, which the handler has changed', async () => {
    const response = await request(app.getHttpServer())
      .post('/ledger/7/view')
      .set('x-tenant', 'acme')
      .expect(200);
    expect(response.body).toMatchObject({ tenant: 'scoped(acme)' });
    expect(given.find(({ router }) => router === 'ledger')).toMatchObject({ tenant: 'acme' });
  });
});

describe("an endpoint of a router with async interceptors, in an app without the router's module", () => {
  const logged: string[] = [];
  const logger = {
    log() {},
    warn() {},
    error: (...args: unknown[]) => void logged.push(args.map(String).join(' ')),
  };

  @Module({ controllers: [said], providers: [BooksService] })
  class EndpointAloneModule {}

  test('fails a request with an error that names the router and says to import it', async () => {
    const { app } = await appWith([EndpointAloneModule], { options: { logger } });
    try {
      await request(app.getHttpServer()).post('/ledger/said').expect(500);
      expect(logged.join('\n')).toContain(
        'AsyncInterceptors(src/ledger/router.ts), a guard or interceptor of a router, runs for ' +
          "an endpoint in an app without that router's module. Import the router, not its " +
          'endpoints alone.',
      );
    } finally {
      await app.close();
    }
  });
});
