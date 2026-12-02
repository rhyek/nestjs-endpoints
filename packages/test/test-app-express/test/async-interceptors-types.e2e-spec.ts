import type { AsyncInterceptor } from 'nestjs-endpoints';
import { router } from 'nestjs-endpoints';
import type { AppRequest, AppResponse } from './create-app';

// The `req` and `res` of an async interceptor, in an app that declares its application type in
// `Register`, as each test app does in its `create-app.ts`: those its adapter hands an endpoint.
// These hold where the app is type-checked (`typecheck`), on each adapter: the tests only run.

describe("an async interceptor's request and response, in an app that registers its type", () => {
  test("are the adapter's own, for a function written in a router's `interceptors`", () => {
    void router({
      interceptors: [
        async ({ req, res, next }) => {
          expectTypeOf(req).not.toBeAny();
          expectTypeOf(req).toEqualTypeOf<AppRequest>();
          expectTypeOf(res).not.toBeAny();
          expectTypeOf(res).toEqualTypeOf<AppResponse>();
          // What each adapter's request has.
          expectTypeOf(req.headers).not.toBeAny();
          await next();
        },
      ],
    });
  });

  test('are the same for one written apart', () => {
    type Args = Parameters<AsyncInterceptor<object>>[0];
    expectTypeOf<Args['req']>().toEqualTypeOf<AppRequest>();
    expectTypeOf<Args['res']>().toEqualTypeOf<AppResponse>();
  });
});
