import type { Provider, Type } from '@nestjs/common';
import { DiscoveryService, ModulesContainer } from '@nestjs/core';
import type { ClientsOption } from './codegen/clients';
import { clientsOnStart } from './codegen/on-start';
import { failure } from './failure';
import { sharedState } from './shared-state';
import { watchRoutingFiles } from './watch';

/** What `NestjsEndpoints.forRoot()` sets for an app. */
export interface RootOptions {
  watch: boolean;
  clients?: ClientsOption;
  generateClientsOnStart: boolean;
}

const { AppRoot, TopLevelRouter } = sharedState;

/** A provider with `mark`, which NestJS's discovery finds in an app as soon as it has scanned it. */
function marked(mark: ClassDecorator): Type {
  class Marked {}
  mark(Marked);
  return Marked;
}

/** A router's folder, to watch, and its file, which the watch keeps its own file near. */
export type Watched = { directory: string; near: string };

/** The provider that checks, as the app instantiates it, that the app has one root. */
const oneRoot: Provider = {
  provide: Symbol('nestjs-endpoints:one-root'),
  inject: [ModulesContainer],
  useFactory: (modules: ModulesContainer) => {
    rootOf(modules);
  },
};

/**
 * The providers of the app's root, `NestjsEndpoints.forRoot()`, with its options: as the app
 * instantiates them, they check that it has one root, and write its clients as the app starts,
 * when it declares some and asks for that.
 */
export function rootProviders(root: RootOptions): Provider[] {
  return [
    marked(AppRoot(root)),
    oneRoot,
    ...(root.clients && root.generateClientsOnStart ? [clientsOnStart(root.clients)] : []),
  ];
}

/**
 * The providers of a top-level router: one made with `router()` that no router lists, the root of
 * an app that has no `forRoot()`. As the app instantiates them, they check that it has one root,
 * and watch the router's folder, when the root asks for it.
 */
export function topLevelRouterProviders(watched: Watched): Provider[] {
  return [marked(TopLevelRouter()), oneRoot, watching(watched)];
}

/**
 * A provider of a router whose folder no other router's is over: a top-level router, or one
 * another lists in `externalRouters`, as a library's. As the app instantiates it, it watches that
 * folder, when the app's root asks for it.
 */
export function watching(watched: Watched): Provider {
  return {
    provide: Symbol('nestjs-endpoints:watching'),
    inject: [ModulesContainer],
    useFactory: async (modules: ModulesContainer) => {
      if (rootOf(modules)?.watch) {
        await watchRoutingFiles(watched);
      }
    },
  };
}

/**
 * The options of an app's root, read from that app's own modules. An app has one root:
 * `NestjsEndpoints.forRoot()`, or else its only top-level router, which has no options. One
 * with two `forRoot()` calls, or with none and two top-level routers, fails here.
 */
export function rootOf(modules: ModulesContainer): RootOptions | undefined {
  const discovery = new DiscoveryService(modules);
  const roots = discovery
    .getProviders({ metadataKey: AppRoot.KEY })
    .map((wrapper) => discovery.getMetadataByDecorator(AppRoot, wrapper));
  if (roots.length > 1) {
    throw failure(
      'NestjsEndpoints.forRoot() is called more than once. An app calls it once, in its root module.',
    );
  }
  const routers = discovery.getProviders({ metadataKey: TopLevelRouter.KEY }).length;
  if (roots.length === 0 && routers > 1) {
    throw failure(
      `this app has ${routers} routers made with router() and no root. Add NestjsEndpoints.forRoot() to its root module, with the app's root router if it has one: NestjsEndpoints.forRoot({ router }).`,
    );
  }
  return roots[0];
}
