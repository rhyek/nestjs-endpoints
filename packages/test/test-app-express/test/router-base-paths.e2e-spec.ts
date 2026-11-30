import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { appWith } from './app-with';
import { openApiDocument } from './openapi-document';

describe('a router with subrouters, and an explicit baseRoute', () => {
  async function setup() {
    const { app } = await appWith([AppModule]);
    return { app, req: request(app.getHttpServer()) };
  }

  test('parent router: own endpoints mount under its baseRoute', async () => {
    const { app, req } = await setup();
    try {
      await req.post('/shop/stats').expect(200, { visitors: 42 });
      await req.post('/shop/promo/today').expect(200, { code: 'TODAY10' });
    } finally {
      await app.close();
    }
  });

  test('sibling dir with its own router.ts is treated as a nested router', async () => {
    const { app, req } = await setup();
    try {
      await req.post('/shop/category/list').expect(200, [{ id: 1, name: 'books' }]);
      await req.post('/shop/cart/add').send({ item: 'ABC' }).expect(200, { added: 'ABC' });
    } finally {
      await app.close();
    }
  });

  test('nested router with endpoint.ts + create.endpoint.ts', async () => {
    // `shop/recipes/` is a nested router. Inside it:
    //   - `endpoint.ts`         → /shop/recipes       (folder path, no leaf)
    //   - `create.endpoint.ts`  → /shop/recipes/create
    const { app, req } = await setup();
    try {
      await req.post('/shop/recipes').expect(200, []);
      await req
        .post('/shop/recipes/create')
        .send({ name: 'Pizza' })
        .expect(200, { id: 1, name: 'Pizza' });
      await req.post('/shop/recipes').expect(200, [{ id: 1, name: 'Pizza' }]);
    } finally {
      await app.close();
    }
  });

  test('explicit baseRoute, not the folder name', async () => {
    const { app, req } = await setup();
    try {
      // Folder is 'blog' but baseRoute: 'articles' is explicit.
      await req.post('/articles/latest').expect(200, { title: 'Hello' });
      await req.post('/blog/latest').expect(404);
    } finally {
      await app.close();
    }
  });

  test('OpenAPI spec contains the multi-segment paths', async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleFixture.createNestApplication();
    app.useLogger(false);
    await app.init();
    try {
      const parsed = JSON.parse(JSON.stringify(openApiDocument(app)));
      expect(parsed.paths).toHaveProperty('/shop/stats');
      expect(parsed.paths).toHaveProperty('/shop/promo/today');
      expect(parsed.paths).toHaveProperty('/shop/category/list');
      expect(parsed.paths).toHaveProperty('/shop/cart/add');
      expect(parsed.paths).toHaveProperty('/shop/recipes');
      expect(parsed.paths).toHaveProperty('/shop/recipes/create');
      expect(parsed.paths).toHaveProperty('/articles/latest');
      expect(parsed.paths).not.toHaveProperty('/blog/latest');
    } finally {
      await app.close();
    }
  });
});
