import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  type INestApplication,
  Module,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import request from 'supertest';
import thrownRouter from '../src/thrown/router';
import { type Thrown, thrown } from '../src/thrown/thrown';
import { VanillaThrownController } from '../src/thrown/vanilla.controller';
import { appWith } from './app-with';

// What a request is answered with when something throws: from a plain NestJS controller's
// method, from an endpoint's handler, and from a router's async interceptors, before
// `await next()` and after it. Each is held to the controller's answer: its status, its body
// and its content type.

/** Where an error is thrown, as the `x-throw-in` header names it. */
const places = ['handler', 'middleware-before', 'middleware-after'] as const;

/** What a request is answered with, of what a client reads. */
async function answer(app: INestApplication, url: string, throws: Thrown, throwsIn?: string) {
  const sent = request(app.getHttpServer()).post(url).set('x-throw', throws);
  const response = await (throwsIn ? sent.set('x-throw-in', throwsIn) : sent);
  return {
    status: response.status,
    body: response.body as unknown,
    type: response.headers['content-type'],
  };
}

@Module({ controllers: [VanillaThrownController] })
class VanillaThrownModule {}

/** A filter that answers every error with what it was, as an app's own filter might. */
@Catch()
class EveryError implements ExceptionFilter {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    this.adapterHost.httpAdapter.reply(
      http.getResponse(),
      { filtered: true, status, name: (error as Error).constructor.name },
      status,
    );
  }
}

describe.each([
  ['NestJS', undefined],
  ['an exception filter of the app', EveryError],
] as const)('an error thrown, as %s answers it', (_, Filter) => {
  let app: INestApplication;
  beforeAll(async () => {
    ({ app } = await appWith([thrownRouter, VanillaThrownModule], {
      configure: (app) => {
        if (Filter) {
          app.useGlobalFilters(new Filter(app.get(HttpAdapterHost)));
        }
      },
    }));
  });
  afterAll(async () => {
    await app?.close();
  });

  // What the request is answered with when nothing throws: each place is reached.
  test('is not, with no error to throw', async () => {
    for (const place of places) {
      const response = await request(app.getHttpServer())
        .post('/thrown/endpoint')
        .set('x-throw-in', place)
        .expect(200);
      expect(response.body).toEqual({ ok: true });
    }
  });

  describe.each(Object.keys(thrown) as Thrown[])('%s', (throws) => {
    test.each(places)('is answered from %s as a plain controller is answered', async (place) => {
      const controller = await answer(app, '/vanilla-thrown', throws);
      // The controller's answer is the error's, not a success.
      expect(controller.status).toBeGreaterThanOrEqual(400);
      expect(await answer(app, '/thrown/endpoint', throws, place)).toEqual(controller);
    });
  });
});
