import type { DynamicModule, ModuleMetadata } from '@nestjs/common';
import type { z } from 'zod';
import type { AsyncInterceptor } from './async-interceptor';
import { failure } from './failure';
import type { InjectOnRequestMap, InjectProvidersMap } from './injections';
import {
  ENDPOINT_OWN_MEMBERS,
  type EndpointOwnMembers,
  type InjectNaming,
  memberItHas,
} from './instance-members';
import {
  assertOneMapPerKey,
  assertPlainPath,
  type GivenContext,
  type RouterContext,
  type WithoutKeys,
} from './router-context';
import { NAMESPACE_NAME, notANamespaceName } from './router-layout';
import type { Guard, Interceptor } from './router-lineage';
import type { RouterMiddlewareList } from './router-middleware';

/**
 * What a router gives every endpoint built with its `query()` and `mutation()`, and every router
 * made with its `subrouter()`, under what those declare themselves: a key both declare is theirs.
 * The router's own instance has none of it.
 */
export type RouterContextOptions<
  RouterInject extends InjectProvidersMap,
  RouterInjectOnRequest extends InjectOnRequestMap,
  RouterPath extends z.ZodObject | undefined,
> = {
  /**
   * Providers to inject into each of those endpoints, as the endpoint
   * option of the same name. A key goes in `inject` or `injectOnRequest`,
   * not both.
   */
  // On each endpoint's `this`, which has its `handler` and `invoke` names to keep.
  inject?: InjectNaming<RouterInject, EndpointOwnMembers>;
  /**
   * Request-time parameters for each of those endpoints, as the endpoint
   * option of the same name.
   */
  injectOnRequest?: WithoutKeys<
    RouterInjectOnRequest,
    keyof RouterInject,
    'is in both inject and injectOnRequest'
  >;
  /**
   * Path parameters of each of those endpoints: a plain `z.object()`
   * whose keys are `:param`s of each of their URLs, as a `$param` folder
   * gives them. An endpoint declares only the parameters of its own.
   *
   * @example
   *   // src/endpoints/clinics/$clinicId/router.ts
   *   context: { path: z.object({ clinicId: z.uuid() }) }
   */
  path?: RouterPath;
};

/** A router as another lists it in `externalRouters`: itself, or as its `register()` returns it. */
export type ListedRouter = Promise<DynamicModule> | RegisteredRouter;

/** A router with the base path the router that lists it gives it, in place of its own. */
export type RegisteredRouter = { router: Promise<DynamicModule>; baseRoute?: string };

/** The keys of a router's `context`. */
export const CONTEXT_KEYS = ['path', 'inject', 'injectOnRequest'] as const;

/**
 * What a router is configured with, of what `router()` and `subrouter()` take: the rest is its
 * `this` (`EndpointRouterOptions`).
 */
export type RouterOptions<
  RouterInject extends InjectProvidersMap,
  RouterInjectOnRequest extends InjectOnRequestMap,
  RouterPath extends z.ZodObject | undefined,
  // What its async interceptors are given: its context, over that of the routers above it.
  Context = GivenContext<RouterInject, RouterInjectOnRequest, RouterPath>,
> = {
  /**
   * The path every URL of this router is under.
   *
   * When omitted, a router made with `router()` is at `/`, or where the router that lists it in
   * `externalRouters` puts it, and a subrouter is at its parent's base path joined with its
   * folder's path from its parent's folder (`$teamId` → `:teamId`).
   */
  baseRoute?: string;
  /**
   * Opt-in namespace segment for the generated SDK's nested `api`
   * object. Does not affect URL routing. Behaves like `baseRoute` for
   * the SDK shape:
   *
   * - `false` / omitted: this router contributes nothing to the
   *   namespace chain. Endpoints inherit the parent's chain (if any).
   * - `true`: on a router made with `router()`, the last segment of its
   *   `baseRoute` (or of the one the router that lists it gives it), or
   *   `root` at `/`; on a subrouter, the last segment of its `baseRoute`,
   *   or else the name of the folder of its router file.
   * - `string`: use this exact value as the segment.
   *
   * Operations receive the full chain as the OpenAPI `x-namespace`
   * extension; `setupCodegen` consumes this to emit the nested SDK.
   */
  namespace?: boolean | string;
  /**
   * Human-readable description for this router's namespace, emitted in
   * the generated clients as a comment on it, so editors show it on
   * hover. Only beside `namespace`.
   */
  description?: string;
  /**
   * Routers from other packages, such as a library of your monorepo: each a router, or
   * `router.register({ baseRoute })` to place it. Each is under this router's base path and in
   * its namespace, with what a subrouter of this router has.
   *
   * Not for routers of this package: a router file of this package imports its parent and is
   * made with its `subrouter()`.
   */
  externalRouters?: ListedRouter[];
  /**
   * Modules whose exports this router's endpoints and providers can
   * inject, and those of every router made with its `subrouter()`.
   */
  imports?: ModuleMetadata['imports'];
  /**
   * Providers for this router's endpoints, and for those of every router
   * made with its `subrouter()`, as the same instances. A subrouter that
   * lists one again has an instance of its own.
   */
  providers?: ModuleMetadata['providers'];
  /**
   * Middleware for this router's `baseRoute` and every URL under it: its
   * endpoints, and those of the routers nested under it. The last entry
   * may be an options object, e.g. `{ exclude: ['list'] }`, where each
   * path is resolved against the router's `baseRoute`.
   */
  middleware?: RouterMiddlewareList;
  /**
   * Interceptors to apply (controller-scoped) to each endpoint of this
   * router and of the routers under it, in the order they run. Each is a
   * NestJS interceptor, or an async function,
   * `async ({ context, req, res, next }) => {}`, which runs code before
   * and after the rest of the request, around `await next()`, with what
   * the router gives its endpoints. What a function returns replaces the
   * response; returning nothing leaves it the endpoint's.
   *
   * @example
   *   interceptors: [
   *     async ({ context, next }) => {
   *       await context.db.transaction(() => next());
   *     },
   *   ]
   */
  interceptors?: (Interceptor | AsyncInterceptor<NoInfer<Context>>)[];
  /**
   * Guards to apply (controller-scoped) to each endpoint of this router
   * and of the routers under it.
   */
  guards?: Guard[];
  /**
   * What the router gives its endpoints and the routers under it:
   * `path`, `inject` and `injectOnRequest`.
   *
   * @example
   *   context: {
   *     path: z.object({ clinicId: z.uuid() }),
   *     inject: { clinics: ClinicsService },
   *   }
   */
  context?: RouterContextOptions<RouterInject, RouterInjectOnRequest, RouterPath>;
};

/**
 * A router's `description` documents its namespace: the options take one only beside
 * `namespace`.
 */
export type DescribesNamespace =
  | { namespace: boolean | string; description?: string }
  | {
      namespace?: undefined;
      description?: '`description` documents a namespace: set `namespace` on this router';
    };

/**
 * What a router's own options give its endpoints, its `context`, with the options checked. `at`
 * names the call that made the router, for the errors.
 */
export function ownContext(
  at: string,
  options: RouterOptions<any, any, any> | undefined,
): RouterContext {
  const given: unknown = options?.context;
  const keys = new Intl.ListFormat('en').format(CONTEXT_KEYS.map((key) => `\`${key}\``));
  if (
    given !== undefined &&
    (typeof given !== 'object' || given === null || Array.isArray(given))
  ) {
    throw failure(`${at}: \`context\` must be an object of ${keys}.`);
  }
  const notContext = Object.keys(given ?? {}).find(
    (key) => !(CONTEXT_KEYS as readonly string[]).includes(key),
  );
  if (notContext !== undefined) {
    throw failure(`${at}: \`context.${notContext}\` is not a key of a context: it takes ${keys}.`);
  }
  const { inject, injectOnRequest, path } = (given ?? {}) as RouterContext;
  const context = { inject, injectOnRequest, path };
  if ((options as { exports?: unknown } | undefined)?.exports !== undefined) {
    throw failure(
      `${at}: \`exports\` is not a router option. What a router provides is for it and the ` +
        'routers under it. To share a provider with another module, provide it in a module, ' +
        'and import that module in both.',
    );
  }
  const { namespace, description } = options ?? {};
  if (typeof namespace === 'string' && !NAMESPACE_NAME.test(namespace)) {
    throw failure(`${at}: \`namespace\`, ${notANamespaceName(namespace)}`);
  }
  if (description !== undefined && !namespace) {
    throw failure(
      `${at}: \`description\` documents a namespace, and this router has none. Set ` +
        '`namespace` on it, or remove `description`.',
    );
  }
  // On each endpoint's `this`; what the router injects into its own is checked with its members.
  for (const key of Object.keys(inject ?? {})) {
    const reason = memberItHas(key, ENDPOINT_OWN_MEMBERS, 'each endpoint');
    if (reason) {
      throw failure(
        `${at}: \`context.inject\` declares \`${key}\`, ${reason}: \`this\` has one member of ` +
          'each name.',
      );
    }
  }
  assertOneMapPerKey(context, at, 'context.');
  assertPlainPath(path, at, '', 'context.path');
  return context;
}
