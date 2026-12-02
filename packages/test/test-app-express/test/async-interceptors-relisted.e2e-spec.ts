import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { contexts } from '../src/relisted/seen';
import { appWith } from './app-with';

// What a router gives its endpoints, and what runs for them, is settled as the first router of
// its tree loads. The part router has async interceptor and a subrouter, which an app loads by
// itself. A router made afterwards that lists the part router and gives its endpoints a
// provider is refused: that subrouter's endpoints, and the part router's async interceptor
// for them, would be without it, with nothing to say so.

describe('a router with async interceptors, one of whose subrouters an app loaded by itself', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  test('is not listed afterwards by a router that gives its endpoints something, which names both', async () => {
    const { default: under } = await import('../src/relisted/part/under/router');
    ({ app } = await appWith([under]));
    const response = await request(app.getHttpServer()).post('/relisted/under/view').expect(200);
    // What the handler and the part router's async interceptor were given: nothing yet.
    expect(response.body).toEqual({ given: [] });
    expect(contexts).toEqual([{}]);

    // Made now, as it is imported: it lists the part router, and gives a provider.
    await expect(import('../src/relisted/whole/router')).rejects.toThrow(
      /relisted[/\\]whole[/\\]router\.ts lists the router of .*relisted[/\\]part[/\\]router\.ts in `externalRouters`, and .*relisted[/\\]part[/\\]under[/\\]router\.ts, a router under it, has loaded already/,
    );
  });
});
