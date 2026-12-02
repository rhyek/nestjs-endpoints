import { Headers, INestApplication } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import { decorated, router } from 'nestjs-endpoints';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import misroutedRouter from '../src/misrouted/router';
import { AuditService } from '../src/workspace/audit.service';
import workspaceRouter from '../src/workspace/router';
import { WorkspaceService } from '../src/workspace/workspace.service';
import { appWith } from './app-with';
import { shown } from './shown';

describe('inject and injectOnRequest on a router', () => {
  let app: INestApplication;
  let req: ReturnType<typeof request>;
  beforeAll(async () => {
    ({ app } = await appWith([AppModule]));
    req = request(app.getHttpServer());
  });
  afterAll(async () => {
    await app.close();
  });
  // Imported once the app is built: an endpoint file evaluated outside any
  // router keeps the default path it is given then.
  const membersList = async () =>
    (await import('../src/workspace/_endpoints/members/list.endpoint')).default;

  test('a router injects into the endpoints it owns, with their own injections', async () => {
    await req.post('/workspace/whoami').set('x-tenant', 't1').set('user-agent', 'ua').expect(200, {
      workspace: 'acme',
      tenant: 't1',
      agent: 'ua',
      audit: 'audited',
    });
  });

  test('endpoints in a subfolder get the router injections', async () => {
    await req
      .post('/workspace/members/list')
      .set('x-tenant', 't1')
      .expect(200, { workspace: 'acme', tenant: 't1' });
  });

  test("a subrouter's endpoints get its parent's injections, beside its own", async () => {
    await req
      .post('/workspace/billing/invoice')
      .set('x-tenant', 't1')
      .expect(200, { billing: 'billing', workspace: 'acme', tenant: 't1' });
  });

  test("invoke() sees the router's inject", async () => {
    const list = await membersList();
    const fixture = await Test.createTestingModule({
      controllers: [list],
      providers: [WorkspaceService],
    }).compile();
    // `injectOnRequest` is not supplied by invoke(), as for an endpoint's own.
    await expect(fixture.get(list).invoke()).resolves.toEqual({
      workspace: 'acme',
      tenant: undefined,
    });
  });

  test("an endpoint built with the router's query() gets its path from its own file", async () => {
    expect(Reflect.getMetadata(PATH_METADATA, await membersList())).toBe('workspace/members/list');
  });

  test('an endpoint may declare a key its router injects, and its own wins', () => {
    workspaceRouter.query({
      route: 'types-only',
      inject: { tenant: AuditService },
      injectOnRequest: { workspace: decorated<number>(Headers('x-workspace')) },
      handler: (params) => {
        expectTypeOf(params.tenant).toEqualTypeOf<AuditService>();
        expectTypeOf(params.workspace).toEqualTypeOf<number>();
        return null;
      },
    });
  });

  test('the handler sees the router keys, with its own or none', () => {
    workspaceRouter.query({
      route: 'types-only',
      injectOnRequest: { agent: decorated<string>(Headers('user-agent')) },
      handler: (params) => {
        expectTypeOf(params.workspace).toEqualTypeOf<WorkspaceService>();
        expectTypeOf(params.tenant).toEqualTypeOf<string>();
        expectTypeOf(params.agent).toEqualTypeOf<string>();
        return null;
      },
    });
    workspaceRouter.query({
      route: 'types-only',
      handler: (params) => {
        expectTypeOf(params.workspace).toEqualTypeOf<WorkspaceService>();
        expectTypeOf(params.tenant).toEqualTypeOf<string>();
        return null;
      },
    });
  });

  test("a router with only injectOnRequest adds it to the handler's own inject", () => {
    router({
      context: {
        injectOnRequest: { tenant: decorated<string>(Headers('x-tenant')) },
      },
    }).query({
      route: 'types-only',
      inject: { workspace: WorkspaceService },
      handler: (params) => {
        expectTypeOf(params.workspace).toEqualTypeOf<WorkspaceService>();
        expectTypeOf(params.tenant).toEqualTypeOf<string>();
        return null;
      },
    });
  });

  test('a router without injections builds an endpoint with only its own', () => {
    router().query({
      route: 'types-only',
      inject: { workspace: WorkspaceService },
      handler: (params) => {
        expectTypeOf(params.workspace).toEqualTypeOf<WorkspaceService>();
        expectTypeOf(params).not.toHaveProperty('tenant');
        return null;
      },
    });
  });
});

describe("an endpoint built with another router's query()", () => {
  test('fails startup in the router that discovers it', async () => {
    await expect(
      Test.createTestingModule({ imports: [misroutedRouter] }).compile(),
    ).rejects.toThrow(
      `nestjs-endpoints: ${shown('src/misrouted/_endpoints/borrowed.endpoint.ts')} is in the ` +
        `folder of ${shown('src/misrouted/router.ts')} but is built with ` +
        `${shown('src/workspace/router.ts')}. Build it with the router of its folder:\n\n` +
        "  import router from '../router';\n\n" +
        '  export default router.query({ ... });',
    );
  });
});
