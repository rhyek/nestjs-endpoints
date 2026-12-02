import {
  type ArgumentMetadata,
  type INestApplication,
  Module,
  type PipeTransform,
} from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import request from 'supertest';
import parityRouter from '../src/parity/router';
import { forget, functioned, handled } from '../src/parity/seen';
import { appWith } from './app-with';

// The parity router gives its endpoints one request value of each kind. NestJS reads them for
// the endpoint's handler, as its parameters. For the router's async interceptor the package
// reads them itself, before the handler: this spec holds the two to the same values, the same
// pipes, and each request to its own.

/** What a global pipe was given, as `type data value`: it marks what it passes on. */
const piped: string[] = [];
const marking: PipeTransform = {
  transform(value: unknown, { type, data }: ArgumentMetadata) {
    const shown =
      typeof value !== 'object' || value === null
        ? String(value)
        : 'method' in value && 'headers' in value
          ? 'the request'
          : 'an object';
    piped.push(`${type} ${String(data)} ${shown}`);
    // But a path parameter: a pipe of the router's makes a number of one.
    return typeof value === 'string' && type !== 'param' ? `piped(${value})` : value;
  },
};

@Module({ providers: [{ provide: APP_PIPE, useValue: marking }] })
class MarkingModule {}

describe("what a router's async interceptors is given of a request, beside what the handler is", () => {
  let app: INestApplication;
  beforeAll(async () => {
    // A secret for its cookies: NestJS reads signed cookies only in an app that has one.
    ({ app } = await appWith([parityRouter, MarkingModule], {
      options: { cookies: { secret: 'parity' } },
    }));
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    forget();
    piped.length = 0;
  });

  const view = (id: number) =>
    request(app.getHttpServer())
      .post(`/parity/${id}/view?id=${id}`)
      .set('x-id', String(id))
      .set('Cookie', `id=${id}`)
      .send({ name: `name ${id}` })
      .expect(200);

  test('is the same value for every kind of decorator, the request itself included', async () => {
    await view(7);
    const [ofFunction] = functioned;
    const [ofHandler] = handled;
    const { request: functionRequest, same, ...values } = ofFunction!;
    const { request: handlerRequest, ...handlerValues } = ofHandler!;
    expect(functionRequest).toBe(handlerRequest);
    expect(same).toBe(true);
    expect(Object.keys(values).sort()).toEqual(Object.keys(handlerValues).sort());
    for (const key of Object.keys(values)) {
      expect([key, values[key]]).toStrictEqual([key, handlerValues[key]]);
    }
    // And what each is, so that the two are not the same mistake.
    expect(values).toMatchObject({
      // No pipe is applied to a header, an IP, a host or a session.
      header: '7',
      ip: expect.any(String),
      session: undefined,
      // A pipe is applied to a search or path parameter, a body's property and a decorator of
      // the app's own: the global one, then the one the decorator was given.
      search: 'piped(7)',
      segment: '7',
      number: 7,
      name: 'piped(name 7)',
      own: 'piped(7)',
      named: 'piped(7)',
      later: 'piped(7)',
      // The endpoint's class: the one the request is for, not the router's own.
      where: expect.stringMatching(/^piped\(\w+Endpoint\./),
      // The app's pipe, then the decorator's own.
      ended: 'piped(7)!',
      // The entry that is no pipe is skipped: the app's alone.
      unpiped: 'piped(7)',
      cookie: 'piped(7)',
      cookies: { id: '7' },
      rawBody: undefined,
      file: undefined,
      files: undefined,
      signedCookies: {},
    });
    expect((values.headers as Record<string, unknown>)['x-id']).toBe('7');
  });

  test('has the global pipe given the same values, once for each of the two', async () => {
    await view(7);
    const times = (entry: string) => piped.filter((given) => given === entry).length;
    // Each part of a request NestJS applies pipes to was given to the pipe.
    for (const entry of [
      'query id 7',
      'param parityId 7',
      'body name name 7',
      'custom undefined 7',
      'custom x-id 7',
      'custom id 7',
    ]) {
      expect([entry, times(entry) > 0]).toEqual([entry, true]);
    }
    // A header, an IP, a host and a session are no part of a request NestJS applies pipes to,
    // and neither is the request: none of them was given to the pipe, for either.
    expect(piped.filter((given) => given.includes('127.0.0.1'))).toEqual([]);
    expect(piped.filter((given) => given.endsWith('the request'))).toEqual([]);
    // Whatever the pipe was given, it was given for both: an even number of times. But for
    // what only the handler has, its own `path` and `input`.
    const ofHandlerAlone = ['param undefined an object', 'body undefined an object'];
    for (const entry of new Set(piped)) {
      if (!ofHandlerAlone.includes(entry)) {
        expect([entry, times(entry) % 2]).toEqual([entry, 0]);
      }
    }
    expect(ofHandlerAlone.map(times)).toEqual([1, 1]);
  });

  test('is of its own request, for requests that run together', async () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    await Promise.all(ids.map(view));
    expect(functioned).toHaveLength(ids.length);
    expect(handled).toHaveLength(ids.length);
    for (const given of [...functioned, ...handled]) {
      const id = given.header as string;
      expect(given).toMatchObject({
        header: id,
        search: `piped(${id})`,
        segment: id,
        number: Number(id),
        name: `piped(name ${id})`,
        own: `piped(${id})`,
        named: `piped(${id})`,
        later: `piped(${id})`,
        ended: `piped(${id})!`,
        cookie: `piped(${id})`,
      });
      expect((given.request as { headers: Record<string, string> }).headers['x-id']).toBe(id);
    }
    expect(functioned.map(({ header }) => Number(header)).sort((a, b) => a - b)).toEqual(ids);
    expect(functioned.every(({ same }) => same)).toBe(true);
  });
});
