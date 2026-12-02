// A process may load this package from two places: an app's own copy, and one a library of its
// monorepo resolved for itself. What either makes is the other's own, because every copy keeps
// what tells its routers and endpoints in one state for the process, not in its own modules.

import type { Type } from '@nestjs/common';
import { type DiscoverableDecorator, DiscoveryService, type ModulesContainer } from '@nestjs/core';
import type { RootOptions } from './app-root';
import type { EndpointDescriptor } from './descriptors';
import type { EndpointSetup } from './endpoint-setups';
import type { DeclaredHooks } from './hook-scopes';

/**
 * The version of what copies share: the keys of `SharedState`, and the shape of what each holds
 * (an `EndpointDescriptor`, the place an `EndpointSetup` takes, `RootOptions`). A copy
 * reads what another wrote, so a change to any of them that an older copy would misread takes a
 * new number: copies of two numbers then leave each other's routers and endpoints alone.
 * `shared-state.spec.ts` pins the shapes.
 */
export const PROTOCOL = 3;

/** What a router's module carries for the router it is nested under. */
export type RouterSubtree = {
  /** Every endpoint of the router and of the routers under it. */
  endpoints: Type[];
  /**
   * Whether the router found anything to serve: an endpoint or a router file in its folder, or a
   * router its `externalRouters` lists.
   */
  found: boolean;
};

/**
 * The apps whose endpoints an OpenAPI document describes. A shared schema's name depends on every
 * endpoint of the app that uses it, so an endpoint is documented with the schemas of its own app:
 * the newest one that mounts it.
 */
export type SwaggerApps = {
  /** The apps created in the process, oldest first. */
  created: WeakRef<ModulesContainer>[];
  /** The same apps, to tell one already in `created`. */
  known: WeakSet<ModulesContainer>;
  /** How many times an endpoint has been set up: one set up again has new schemas. */
  setups: number;
};

export type SharedState = {
  /**
   * Marks the class of an endpoint a setup has mounted, with its descriptor. NestJS's discovery
   * finds an app's endpoints among its controllers by this mark.
   */
  MountedEndpoint: DiscoverableDecorator<EndpointDescriptor>;
  /** Marks a class that declares lifecycle hooks. */
  DeclaresHooks: DiscoverableDecorator<DeclaredHooks>;
  /** Marks a provider of the module `NestjsEndpoints.forRoot()` returns, with its options. */
  AppRoot: DiscoverableDecorator<RootOptions>;
  /** Marks a provider of the module of a router made with `router()` that no router lists. */
  TopLevelRouter: DiscoverableDecorator<undefined>;
  /**
   * The folder of each router that has loaded, by the class of its module: an app's routers are
   * those whose module it has, whichever copy made them.
   */
  routerFolders: WeakMap<object, string>;
  /** The setup of each endpoint's class: having one is what tells an endpoint. */
  setups: WeakMap<object, EndpointSetup>;
  /**
   * The `description` of each router that has one, by its namespace chain joined with `/`: the
   * last one given for a namespace.
   */
  descriptions: Map<string, string>;
  /**
   * The key, on what `router()` and `subrouter()` return, that tells a router. Under it, a
   * router has its `file` and its `parent`'s, which the router that finds its file reads, and
   * what the router that lists it in `externalRouters` calls: `listedBy()` and `placedUnder()`,
   * which take that router's context, providers and layout. Their shapes are part of the
   * protocol too.
   */
  router: symbol;
  /** The key, on a router's module, of its `RouterSubtree`. */
  subtree: symbol;
  /** The apps whose endpoints an OpenAPI document describes. */
  swaggerApps: SwaggerApps;
  /**
   * The responses whose endpoint answers `null`, which it hands NestJS as the JSON text
   * `'null'`: an async interceptor's `next()` resolves to `null` for them.
   */
  nullBodies: WeakSet<object>;
};

/** Where the state is: the same symbol in every copy, as the registry gives it by name. */
const KEY = Symbol.for(`nestjs-endpoints/${PROTOCOL}`);

// The first copy loaded makes each part, and a copy with a part that one lacked adds it.
const state = ((globalThis as { [KEY]?: Partial<SharedState> })[KEY] ??= {});
state.MountedEndpoint ??= DiscoveryService.createDecorator();
state.DeclaresHooks ??= DiscoveryService.createDecorator();
state.AppRoot ??= DiscoveryService.createDecorator();
state.TopLevelRouter ??= DiscoveryService.createDecorator();
state.routerFolders ??= new WeakMap();
state.setups ??= new WeakMap();
state.descriptions ??= new Map();
state.router ??= Symbol('nestjs-endpoints:router');
state.subtree ??= Symbol('nestjs-endpoints:subtree');
state.swaggerApps ??= { created: [], known: new WeakSet(), setups: 0 };
state.nullBodies ??= new WeakSet();

/** What every copy of the package in the process shares, read once as this copy loads. */
export const sharedState = state as SharedState;
