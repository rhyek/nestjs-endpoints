// What tells a router, in every copy of the package a process loads: the key it carries, and what
// the router that finds its file, or lists it in `externalRouters`, reads and calls under that key.

import type { DynamicModule } from '@nestjs/common';
import type { EndpointRouter } from './endpoint-router';
import { failure } from './failure';
import type { RouterContext } from './router-context';
import type { Listing, RouterPlace } from './router-layout';
import type { Lineage } from './router-lineage';
import type { SharedProviders } from './router-modules';
import type { ListedRouter, RegisteredRouter } from './router-options';
import { sharedState } from './shared-state';

const { router: ROUTER } = sharedState;

/**
 * What a router has of the router above it, its parent or the one that lists it in
 * `externalRouters`, from when that router is made.
 */
export type Above = {
  file: string;
  /** What it gives its endpoints, and the routers under it. */
  readonly context: RouterContext;
  /** Its providers and imports, as the routers under it have them. */
  providers: SharedProviders;
  /** Its guards and interceptors, after those of the routers above it. */
  readonly lineage: Lineage;
};

/**
 * What a router carries under the key that tells a router: who it is, for the router that finds
 * its file, and how it is put under the router that lists it in `externalRouters`. One copy of
 * the package calls another's, so its shape is part of what copies share.
 */
export type RouterHandle = {
  file: string;
  /** Where in its file it is made, `line:column`: it tells the routers one file makes apart. */
  site: string;
  /** The file of the router whose `subrouter()` made it; none for one made with `router()`. */
  parent: string | undefined;
  /**
   * Has it take the context, the providers and the guards and interceptors of the router that
   * lists it, `above`, as a subrouter of that router has its parent's. When that router is made.
   */
  listedBy: (above: Above) => void;
  /** Places it under the place of the router that lists it. When that router loads. */
  placedUnder: (place: RouterPlace, listing: Listing) => void;
  /**
   * The file of the first router of its tree that has begun to load: itself, a router made
   * with its `subrouter()`, or one it lists, and so on down. None while none has. What a
   * router's endpoints are given is settled as it loads, so a router is listed before any of
   * its tree does.
   */
  loaded: () => string | undefined;
};

/** `module` as a router: with the handle that tells it one. */
export function withHandle<T extends Promise<DynamicModule>>(module: T, handle: RouterHandle): T {
  return Object.assign(module, { [ROUTER]: handle });
}

/** Whether `value` is what `router()` and `subrouter()` return. */
export function isRouter(value: unknown): value is EndpointRouter<any, any, any> {
  return value instanceof Promise && ROUTER in value;
}

/**
 * Whether `value` is a router a copy of the package that shares no state with this one made: a
 * version whose routers tell themselves by a key of its own (`PROTOCOL`, shared-state.ts).
 */
export function isRouterOfAnotherVersion(value: unknown): boolean {
  return (
    value instanceof Promise &&
    Object.getOwnPropertySymbols(value).some(
      (key) => key !== ROUTER && key.description === ROUTER.description,
    )
  );
}

/** Why a router of another version can't be used, after what is given it. */
export const ANOTHER_VERSION =
  "a router made by another version of nestjs-endpoints, which this one can't use. Every " +
  'package that makes or lists routers uses the same version of it.';

/** What tells a router, of a value `isRouter` says is one. */
export function handleOf(router: EndpointRouter<any, any, any>): RouterHandle {
  return (router as unknown as Record<symbol, RouterHandle>)[ROUTER];
}

/** A router as another lists it in `externalRouters`. */
export type Listed = { router: Promise<DynamicModule>; handle: RouterHandle; listing: Listing };

/** The routers a router's `externalRouters` lists, each with how it is listed. `at` starts errors. */
export function listedRouters(at: string, routers: ListedRouter[] | undefined): Listed[] {
  return (routers ?? []).map((entry) => {
    const registered = (isRouter(entry) ? { router: entry } : entry) as
      | Partial<RegisteredRouter>
      | undefined;
    const { router, ...listing } = registered ?? {};
    if (isRouterOfAnotherVersion(entry) || isRouterOfAnotherVersion(router)) {
      throw failure(`${at}: \`externalRouters\` lists ${ANOTHER_VERSION}`);
    }
    if (!isRouter(router)) {
      const name = (entry as { name?: string } | undefined)?.name || 'a value';
      throw failure(
        `${at}: \`externalRouters\` lists ${name}, which is not a router. A router is made ` +
          'with router(), and is listed as it is or as its register() returns it.',
      );
    }
    return { router, handle: handleOf(router), listing };
  });
}
