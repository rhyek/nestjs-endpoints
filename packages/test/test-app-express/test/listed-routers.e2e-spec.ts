import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import clinicsRouter from '../src/clinics/router';
import { ran } from '../src/shared/ran';
import { appWith, namesFirst } from './app-with';

// A router another lists in `externalRouters`, over HTTP: where it is, and what the router that
// lists it gives its endpoints and runs for them. The clinics router lists the shared router,
// which stands for a library's, under `common`; the shared router has a subrouter, `audit`.

describe('a router another lists in `externalRouters`, over HTTP', () => {
  let app: INestApplication;
  beforeAll(async () => {
    ({ app } = await appWith([clinicsRouter], { options: namesFirst }));
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    ran.length = 0;
  });

  const call = (method: 'get' | 'post', url: string) =>
    request(app.getHttpServer())[method](url).set('x-tenant', 'acme');

  test('is served under the base path of the router that lists it, and nowhere else', async () => {
    await call('get', '/clinics/7/common/items/3/view').expect(200);
    await call('get', '/common/items/3/view').expect(404);
    await call('get', '/clinics/7/shared/items/3/view').expect(404);
    await call('get', '/shared/items/3/view').expect(404);
  });

  test('has the provider, the request value and the path parameter that router gives', async () => {
    const response = await call('get', '/clinics/7/common/items/3/view').expect(200);
    expect(response.body).toEqual({
      item: 3,
      clinic: 7,
      tenant: 'tenant acme',
      through: 'listing',
    });
  });

  test("runs that router's middleware, guard and interceptors of each kind before its own", async () => {
    await call('get', '/clinics/7/common/items/3/view').expect(200);
    expect(ran).toEqual([
      'listing middleware',
      'listed middleware',
      'listing guard',
      'listed guard',
      'listing around 7',
      'listing interceptor',
      'listed around acme',
    ]);
  });

  test("is refused by that router's guard", async () => {
    await call('get', '/clinics/7/common/items/3/view').set('x-refuse', 'yes').expect(403);
    expect(ran).not.toContain('listed guard');
  });

  test("has that router's path parameter validated, as its own is", async () => {
    const ofListing = await call('get', '/clinics/seven/common/items/3/view').expect(400);
    expect(ofListing.body.errors[0].path).toEqual(['clinicId']);
    const ofItsOwn = await call('get', '/clinics/7/common/items/three/view').expect(400);
    expect(ofItsOwn.body.errors[0].path).toEqual(['itemId']);
  });

  test("is left out of that router's middleware where its `exclude` says, by a path under it, and not of its async interceptors", async () => {
    await call('post', '/clinics/7/common/items/3/rename').send({ name: 'new' }).expect(200);
    expect(ran).toEqual([
      'listed middleware',
      'listing guard',
      'listed guard',
      'listing around 7',
      'listing interceptor',
      'listed around acme',
    ]);
  });

  test('answers each result of its output union', async () => {
    const renamed = await call('post', '/clinics/7/common/items/3/rename').send({ name: 'new' });
    expect([renamed.status, renamed.body]).toEqual([
      200,
      { result: 'renamed', name: 'new', through: 'listing' },
    ]);
    const taken = await call('post', '/clinics/7/common/items/3/rename').send({ name: 'taken' });
    expect([taken.status, taken.body]).toEqual([200, { result: 'taken', through: 'listing' }]);
  });

  test('gives the same to a router made with its `subrouter()`', async () => {
    const response = await call('get', '/clinics/7/common/audit/log').expect(200);
    expect(response.body).toEqual({ tenant: 'tenant acme', through: 'listing' });
    expect(ran).toEqual([
      'listing middleware',
      'listed middleware',
      'listing guard',
      'listed guard',
      'listing around 7',
      'listing interceptor',
      'listed around acme',
    ]);
  });
});
