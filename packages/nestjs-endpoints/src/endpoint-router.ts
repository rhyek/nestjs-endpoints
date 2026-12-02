import {
  DynamicModule,
  Inject,
  MiddlewareConsumer,
  Module,
  NestModule,
  Provider,
  Type,
} from '@nestjs/common';
import { ApplicationConfig, HttpAdapterHost, ModulesContainer } from '@nestjs/core';
import type { z } from 'zod';
import { topLevelRouterProviders, watching } from './app-root';
import { interceptorsOf } from './async-interceptor';
import { type EndpointBuilders, routerBuilders } from './endpoint-builders';
import { failure } from './failure';
import { getCallsite } from './helpers';
import { hooksAreCalled } from './hook-scopes';
import type { Injected, InjectOnRequestMap, InjectProvidersMap } from './injections';
import {
  declaredMembers,
  type InjectNaming,
  type InstanceMembers,
  type InstanceOptions,
  type MethodsMap,
} from './instance-members';
import { LazyPromise } from './lazy-promise';
import { appRoutes, warnOfRouteOrder } from './names-beside';
import {
  type GivenContext,
  isEmptyContext,
  mergeContext,
  type MergedPath,
  type Overriding,
  type RouterContext,
} from './router-context';
import {
  type Above,
  type Listed,
  listedRouters,
  type RouterHandle,
  withHandle,
} from './router-handle';
import { type Listing, placeOf, type RouterPlace } from './router-layout';
import { applyLineage, type Lineage, lineageOf, NO_LINEAGE } from './router-lineage';
import { loadRouter } from './router-loading';
import {
  type AppliedMiddleware,
  applyRouterMiddleware,
  parseMiddleware,
} from './router-middleware';
import {
  hasModule,
  importInto,
  orderModule,
  sharedProviders,
  type SharedProviders,
} from './router-modules';
import {
  type DescribesNamespace,
  ownContext,
  type RegisteredRouter,
  type RouterOptions,
} from './router-options';
import { shownSource } from './routing-files';
import { type RouterSubtree, sharedState } from './shared-state';
import { instantiatedIn } from './swagger-schemas';
import { joinRoute } from './url-segments';

/**
 * A provider every router has, which an app creates as it starts: it tells the endpoints'
 * OpenAPI metadata which app they are in. An endpoint tells it too when it is instantiated,
 * which an endpoint that injects a request-scoped provider is not until a request.
 */
const appOfRouter: Provider = {
  provide: Symbol('nestjs-endpoints:app'),
  inject: [ModulesContainer],
  useFactory: (modules: ModulesContainer) => instantiatedIn(modules),
};

const { subtree: SUBTREE, routerFolders } = sharedState;

/**
 * What a router's module carries for the router it is nested under. A property, which a module
 * spread into another keeps.
 */
function subtreeOf(module: DynamicModule): RouterSubtree | undefined {
  return (module as unknown as Record<symbol, RouterSubtree | undefined>)[SUBTREE];
}

/** The folders of the routers an app has, of every copy of the package: those of its `modules`. */
export function routerFoldersIn(modules: ModulesContainer): string[] {
  return [...modules.values()].flatMap(({ metatype }) => {
    const folder = routerFolders.get(metatype);
    return folder === undefined ? [] : [folder];
  });
}

/** Every endpoint of a router's subtree, read off its module. */
export function endpointsUnder(module: DynamicModule): Type[] {
  return subtreeOf(module)?.endpoints ?? [];
}

/** Whether a router's module found nothing to serve: no endpoint or router file, nothing listed. */
export function foundNothing(module: DynamicModule): boolean {
  return subtreeOf(module)?.found === false;
}

/**
 * What `router()` and `subrouter()` take. `RouterInject`, `RouterInjectOnRequest` and
 * `RouterPath` are its `context`; `Inject` is its own `inject`.
 *
 * A router's lifecycle hooks and methods, written as methods and not as arrow functions,
 * have on `this` what its own `inject` gives, with its `properties` and `methods`. The three
 * are the router's own: its endpoints and the routers under it have none of them.
 */
export type EndpointRouterOptions<
  RouterInject extends InjectProvidersMap,
  RouterInjectOnRequest extends InjectOnRequestMap,
  RouterPath extends z.ZodObject | undefined,
  Inject extends InjectProvidersMap = undefined,
  Properties = object,
  // As `router()` has them when the router declares none.
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  Methods = {},
  // What its async interceptors are given: its context, over that of the routers above it.
  Context = GivenContext<RouterInject, RouterInjectOnRequest, RouterPath>,
> = RouterOptions<RouterInject, RouterInjectOnRequest, RouterPath, Context> &
  DescribesNamespace & {
    /**
     * Providers to inject into the router's own instance: on `this` in
     * its lifecycle hooks, methods and the getters of its `properties`.
     * Its endpoints and the routers under it do not have them: give
     * those theirs in `context`.
     */
    inject?: InjectNaming<Inject, 'configure'>;
  } & InstanceOptions<Injected<Inject>, Properties, Methods, 'configure'>;

/** What `router()` takes besides: the names the router that lists this one gives its endpoints. */
type Expecting<Expects extends InjectOnRequestMap> = {
  /**
   * The names this router's endpoints are given by the router that lists it in
   * `externalRouters`, each typed with `given<T>()`. A library's router declares here what the
   * app's router gives it: the app decides how, in its own `context`.
   *
   * ```ts
   * expects: { db: given<Db>(), user: given<AppUser>() }
   * ```
   */
  expects?: Expects;
};

type AnyRouterOptions = EndpointRouterOptions<any, any, any, any, any, any, any> & Expecting<any>;

/**
 * What `router()` and `subrouter()` return: the module a router file exports by default,
 * carrying the router's `query()` and `mutation()`, which build its endpoints, and its
 * `subrouter()`, which makes the routers nested under it.
 */
export type EndpointRouter<
  RouterInject extends InjectProvidersMap = undefined,
  RouterInjectOnRequest extends InjectOnRequestMap = undefined,
  RouterPath extends z.ZodObject | undefined = undefined,
> = Promise<DynamicModule> &
  EndpointBuilders<RouterInject, RouterInjectOnRequest, RouterPath> & {
    /**
     * This router as another lists it in `externalRouters`, with a base path in place of its
     * own: the app that lists a library's router says where it is.
     *
     * ```ts
     * export default router({
     *   externalRouters: [sharedRouter.register({ baseRoute: 'v1/shared' })],
     * });
     * ```
     */
    register: (listing?: Listing) => RegisteredRouter;
    /**
     * Makes a router nested under this one, in a `router.ts` of a folder under this router's.
     * It takes the options `router()` takes, and its endpoints receive this router's `context`
     * under its own: a key both declare is the subrouter's. It has this router's `providers`
     * and `imports` too, as the same instances, and its guards, interceptors and middleware.
     *
     * ```ts
     * // src/endpoints/clinics/$clinicId/router.ts
     * import router from '../router.js';
     *
     * export default router.subrouter({
     *   context: { path: z.object({ clinicId: z.uuid() }) },
     * });
     * ```
     */
    subrouter: <
      ChildInject extends InjectProvidersMap = undefined,
      ChildInjectOnRequest extends InjectOnRequestMap = undefined,
      ChildPath extends z.ZodObject | undefined = undefined,
      Inject extends InjectProvidersMap = undefined,
      Properties extends object = object,
      // eslint-disable-next-line @typescript-eslint/no-empty-object-type
      Methods extends MethodsMap = {},
    >(
      options?: EndpointRouterOptions<
        ChildInject,
        ChildInjectOnRequest,
        ChildPath,
        Inject,
        Properties,
        Methods,
        GivenContext<
          Overriding<RouterInject, ChildInject, ChildInjectOnRequest>,
          Overriding<RouterInjectOnRequest, ChildInjectOnRequest, ChildInject>,
          MergedPath<RouterPath, ChildPath>
        >
      >,
    ) => EndpointRouter<
      // `Extract` only tells the compiler what each merge is, while generic.
      Extract<Overriding<RouterInject, ChildInject, ChildInjectOnRequest>, InjectProvidersMap>,
      Extract<
        Overriding<RouterInjectOnRequest, ChildInjectOnRequest, ChildInject>,
        InjectOnRequestMap
      >,
      Extract<MergedPath<RouterPath, ChildPath>, z.ZodObject | undefined>
    >;
  };

/**
 * What a router has as it is made, which its registration and the routers made with its
 * `subrouter()` read.
 */
type Router = {
  file: string;
  /** Where in its file it is made, `line:column`: it tells the routers one file makes apart. */
  site: string;
  /** The routers made with its `subrouter()`, each by what tells it, as each is made. */
  subrouters: RouterHandle[];
  /**
   * Whether it gives the endpoints under it anything that is settled as their router loads: a
   * context, a guard or an interceptor, of its own or of its parents.
   */
  gives: () => boolean;
  /**
   * What it gives its endpoints: its own, over that of the router above it. Read when it is
   * needed, as a router that lists this one in `externalRouters` may be made after it.
   */
  readonly context: RouterContext;
  /** Its providers and imports, as its subrouters have them. */
  providers: SharedProviders;
  /** Its guards and interceptors, after those of the routers above it. Read as it loads. */
  readonly lineage: Lineage;
  /**
   * The router above it, from when that router is made: its parent, or the router that lists it
   * in `externalRouters`. What it gives its endpoints, its providers and its guards and
   * interceptors are under that router's.
   */
  above: () => Above | undefined;
  instance: RouterInstance;
};

type MadeWith = {
  file: string;
  /** Where in its file it is made, `line:column`: it tells the routers one file makes apart. */
  site: string;
  /** The call that made it, and where: how its errors begin. */
  at: string;
  /** The options `router()` or `subrouter()` was given. */
  options: AnyRouterOptions | undefined;
  /** The router whose `subrouter()` made this one. */
  parent: Router | undefined;
  /** The routers its `externalRouters` lists. */
  listed: Listed[];
};

/**
 * What a router declares for the instance of its module, and what the routers under it read
 * of where it is: its lifecycle hooks, properties and methods, and what its own `inject` gives
 * them; its place in NestJS's order, where it is, and its middleware.
 */
type RouterInstance = {
  members: InstanceMembers;
  inject: InjectProvidersMap;
  /**
   * The module that has the members: one the router's own module imports, and the routers
   * under it by `order`, so that NestJS starts this router before them. Built once.
   */
  module: () => DynamicModule;
  /** Exports nothing; imports `module()` once the router has one, and the `order` above. */
  order: DynamicModule;
  /**
   * The place of the router above it, which it is placed under: its parent's, or, once that
   * router loads and places it, that of the router that lists it. What it is under in NestJS's
   * order comes with it.
   */
  placeAbove: () => RouterPlace | undefined;
  /** How the router that lists it in `externalRouters` placed it; none for any other router. */
  placed?: { place: RouterPlace; listing: Listing };
  /**
   * Its place, as the routers under it read it: the one it registered with, or, while it has
   * not, the one its options, its file and the router above it give.
   */
  place: () => RouterPlace;
  registeredAs: (place: RouterPlace) => void;
  /** The class of its own module, once it has registered: how an app is seen to have it. */
  ownModule?: Type;
  /**
   * Its middleware, after that of the routers above it, the outermost first: a router applies
   * that of the routers above it that an app loads it without.
   */
  middleware: () => AppliedMiddleware[];
};

/**
 * A router's endpoints are given every name it `expects`: by its own context, or by that of
 * the router that lists it in `externalRouters`, `listedBy`. Checked as it loads, when both are
 * known.
 */
function assertGiven(
  { at, options }: MadeWith,
  context: RouterContext,
  listedBy: string | undefined,
): void {
  const given = { ...context.inject, ...context.injectOnRequest };
  const missing = Object.keys(options?.expects ?? {}).filter((name) => !Object.hasOwn(given, name));
  if (missing.length === 0) {
    return;
  }
  const names = new Intl.ListFormat('en').format(missing.map((name) => `\`${name}\``));
  throw failure(
    listedBy
      ? `${at}: \`expects\` names ${names}, which ${shownSource(listedBy)}, the router that lists it ` +
          `in \`externalRouters\`, does not give its endpoints. Add ${names} to the ` +
          '`context` of that router.'
      : `${at}: \`expects\` names ${names}, and no router lists it in \`externalRouters\`: an ` +
          'app lists it in the `externalRouters` of a router whose `context` gives them.',
  );
}

/**
 * `module` as a router: with the builders of its endpoints, its `subrouter()`, and `register()`,
 * which returns it as another router lists it.
 */
function asRouter(
  module: Promise<DynamicModule>,
  router: Router,
  handle: RouterHandle,
): EndpointRouter<any, any, any> {
  const members: Pick<EndpointRouter<any, any, any>, 'query' | 'mutation' | 'subrouter'> = {
    ...routerBuilders(router),
    subrouter: (options) => {
      // Reads its calling file as `router()` does: the router file that calls it.
      const subrouter = createLazily(getCallsite(), options, router);
      hasRoutersUnder(router);
      return subrouter;
    },
  };
  const created = withHandle(Object.assign(module, members), handle);
  return Object.assign(created, {
    register: (listing: Listing = {}): RegisteredRouter => ({ router: created, ...listing }),
  });
}

/**
 * A router that has one under it by `subrouter()` or by `externalRouters` keeps its providers
 * where that one finds them, and its members where that one starts after them.
 */
function hasRoutersUnder({ providers, instance }: Router): void {
  providers.wanted = true;
  if (instance.members.any) {
    importInto(instance.order, instance.module());
  }
}

/**
 * Captures what must be read at the call itself — the calling file, and the router whose
 * `subrouter()` it is — and defers the rest until the module is awaited.
 * NestJS awaits it while scanning modules, after the app's whole import graph
 * has been evaluated, so an endpoint file the router then imports finds the
 * modules it depends on ready, the router's own among them.
 *
 * What the router gives its endpoints is settled here, not when it is
 * awaited: its own context over that of its parent.
 */
function createLazily(
  { file: callsiteFile, site }: { file: string; site: string },
  options: AnyRouterOptions | undefined,
  parent?: Router,
): EndpointRouter<any, any, any> {
  const at = `${parent ? 'subrouter()' : 'router()'} in ${shownSource(callsiteFile)}`;
  const made: MadeWith = {
    file: callsiteFile,
    site,
    at,
    options,
    parent,
    listed: listedRouters(at, options?.externalRouters),
  };
  const own = ownContext(made.at, options);
  const subrouters: RouterHandle[] = [];
  // The router that lists this one in `externalRouters`, once one does.
  let listedBy: Above | undefined;
  const above = () => parent ?? listedBy;
  // Its context, for the one the router above it had when it was read last.
  let given: { above: RouterContext | undefined; context: RouterContext } | undefined;
  const middleware = parseMiddleware(options?.middleware);
  // Its async interceptors, each run of them one interceptor of NestJS's in their place.
  const { interceptors, settle: settleInterceptors } = interceptorsOf(
    callsiteFile,
    options?.interceptors,
  );
  // Its guards and interceptors are among its providers: one instance of each.
  const { lineage: ownLineage, providers: checks } = lineageOf({
    guards: options?.guards,
    interceptors,
  });
  const providers = sharedProviders(
    callsiteFile,
    { imports: options?.imports, providers: [...(options?.providers ?? []), ...checks] },
    () => above()?.providers,
  );
  // In a module apart from its endpoints: one of its endpoints that lists one again has an
  // instance of its own, which NestJS makes in the endpoint's module by the same class.
  if (checks.length) {
    providers.wanted = true;
  }
  const instance = routerInstance(made, providers, middleware);
  const router: Router = {
    file: callsiteFile,
    site,
    subrouters,
    gives: () =>
      !isEmptyContext(own) ||
      [options?.guards, options?.interceptors].some((given) => (given?.length ?? 0) > 0) ||
      (parent?.gives() ?? false),
    get context() {
      const aboveContext = above()?.context;
      if (!given || given.above !== aboveContext) {
        given = { above: aboveContext, context: mergeContext(aboveContext ?? {}, own) };
      }
      return given.context;
    },
    providers,
    get lineage() {
      const aboveLineage = above()?.lineage ?? NO_LINEAGE;
      // Its async interceptors are given what the router gives its endpoints, as that is by
      // now: a router an app never loads is read here by the routers under it.
      settleInterceptors(router.context);
      return {
        guards: [...aboveLineage.guards, ...ownLineage.guards],
        interceptors: [...aboveLineage.interceptors, ...ownLineage.interceptors],
      };
    },
    above,
    instance,
  };
  const handle: RouterHandle = {
    file: callsiteFile,
    site,
    parent: parent?.file,
    loaded: () =>
      loading
        ? callsiteFile
        : [...subrouters, ...made.listed.map((listed) => listed.handle)]
            .map((under) => under.loaded())
            .find((file) => file !== undefined),
    listedBy: (lister) => {
      if (loading) {
        throw failure(
          `${shownSource(lister.file)} lists the router of ${shownSource(callsiteFile)} in ` +
            '`externalRouters`, which has loaded already: where it is, and what its endpoints ' +
            'are given, are settled as it loads. List it before an app loads it.',
        );
      }
      if (parent) {
        throw failure(
          `${shownSource(lister.file)} lists the router of ${shownSource(callsiteFile)} in ` +
            `\`externalRouters\`, which is a subrouter of ${shownSource(parent.file)}: it is under ` +
            'that router.',
        );
      }
      if (listedBy) {
        throw failure(
          `${shownSource(lister.file)} lists the router of ${shownSource(callsiteFile)} in ` +
            `\`externalRouters\`, which ${shownSource(listedBy.file)} lists already. A router is ` +
            'under one router.',
        );
      }
      listedBy = lister;
    },
    placedUnder: (place, listing) => {
      // One that loaded by itself before, as a test loads it, keeps the place it took then: the
      // router that lists it may place it there too, and nowhere else.
      if (loading) {
        const listed = placeOf(
          { file: callsiteFile, site, order: instance.order },
          options,
          place,
          listing,
        );
        const where = movedFrom(listed, instance.place());
        if (where) {
          throw failure(
            `the router of ${shownSource(callsiteFile)} is under ` +
              `${where.now} in this app, and was under ${where.before} as it loaded before, ` +
              'without the router that lists it. A router registers once in a process, so ' +
              'that one keeps the first place. Load it by itself in another test file.',
          );
        }
        return;
      }
      instance.placed = { place, listing };
    },
  };
  for (const listed of made.listed) {
    // A router under the one it lists that loaded by itself, as a test loads one, has what the
    // routers above it gave it then. What this one gives would not reach its endpoints.
    const under = listed.handle.loaded();
    if (under !== undefined && under !== listed.handle.file && router.gives()) {
      throw failure(
        `${shownSource(callsiteFile)} lists the router of ${shownSource(listed.handle.file)} in ` +
          `\`externalRouters\`, and ${shownSource(under)}, a router under it, has loaded ` +
          'already: what its endpoints are given, and the guards and interceptors that run for ' +
          'them, were settled as it loaded, without those of this router. List the router ' +
          'before an app loads a router under it.',
      );
    }
    listed.handle.listedBy(router);
  }
  if (made.listed.length > 0) {
    hasRoutersUnder(router);
  }
  // Whether it has begun to load, which settles where it is and what it gives.
  let loading = false;
  const load = () => {
    loading = true;
    return registerRouter(made, router);
  };
  parent?.subrouters.push(handle);
  return asRouter(new LazyPromise(load), router, handle);
}

/**
 * How a router's place `now` differs from the one it took `before`, each as an error names it;
 * none when it is the same. The namespaces are told where the base path alone does not tell the
 * two apart.
 */
function movedFrom(
  now: RouterPlace,
  before: RouterPlace,
): { now: string; before: string } | undefined {
  const sameBase = now.basePath === before.basePath;
  if (sameBase && now.namespaceChain.join('/') === before.namespaceChain.join('/')) {
    return undefined;
  }
  const where = ({ basePath, namespaceChain }: RouterPlace) =>
    `"/${basePath}"` + (sameBase ? ` in the namespace "${namespaceChain.join('/')}"` : '');
  return { now: where(now), before: where(before) };
}

/** A router's instance, for the router `made` describes. */
function routerInstance(
  made: MadeWith,
  providers: SharedProviders,
  ownMiddleware: ReturnType<typeof parseMiddleware>,
): RouterInstance {
  const { file, site, at, options, parent } = made;
  const members = declaredMembers(options ?? {}, {
    at,
    owner: 'router',
    injected: Object.keys(options?.inject ?? {}),
    own: ['configure'],
  });
  const order = orderModule(parent ? [parent.instance.order] : []);
  let module: DynamicModule | undefined;
  let registered: RouterPlace | undefined;
  // What a router under it was given before this one registered.
  let assumed: RouterPlace | undefined;
  const instance: RouterInstance = {
    inject: options?.inject,
    members,
    order,
    middleware: () => {
      const basePath = instance.place().basePath;
      return [
        ...(parent?.instance.middleware() ?? []),
        {
          handlers: ownMiddleware.handlers,
          // Each given from the router's own base path.
          exclude: ownMiddleware.exclude.map((p) => joinRoute(basePath, p)),
          basePath,
          isIn: (modules) => hasModule(modules, instance.ownModule),
        },
      ];
    },
    placeAbove: () => (parent ? parent.instance.place() : instance.placed?.place),
    registeredAs: (place) => {
      // A router under it that registered before took it to be where `assumed` says, and
      // registers once: where an app places this one elsewhere, that router is misplaced.
      const where = assumed && movedFrom(place, assumed);
      if (where) {
        throw failure(
          `the router of ${shownSource(file)} is under ${where.now} in ` +
            `this app, and was under ${where.before} for a subrouter of it that was ` +
            'loaded before, without the routers above it. A router registers once in a ' +
            'process, so that one keeps the first place. Load it by itself in another test ' +
            'file.',
        );
      }
      registered = place;
    },
    place: () => {
      if (registered) {
        return registered;
      }
      assumed = placeOf(
        { file, site, order },
        options,
        instance.placeAbove(),
        instance.placed?.listing,
      );
      return assumed;
    },
    module: () => {
      if (!module) {
        class RouterInstanceModule {
          constructor() {
            members.initialize(this);
          }
        }
        Module({})(RouterInstanceModule);
        // Only a router that declares a member has any: nothing else reads them from its module.
        members.defineOn(
          RouterInstanceModule,
          instance.inject,
          `the router of ${shownSource(file)}`,
        );
        module = {
          module: RouterInstanceModule,
          // What is injected into it, and the order above: a subrouter's parent is known here.
          imports: [...providers.inherited(), ...(parent ? [parent.instance.order] : [])],
        };
      }
      return module;
    },
  };
  return instance;
}

/**
 * Makes a router: the top of a router tree, the default export of its `router.ts`. Its folder
 * is its file's: it serves the endpoint files there and in the folders below, and nests the
 * routers it finds below, each made with its `subrouter()`. It is at `/` unless it sets
 * `baseRoute`, or the router that lists it in `externalRouters` places it.
 *
 * ```ts
 * // src/endpoints/router.ts
 * export default router({ providers: [OrdersService] });
 * ```
 */
export function router<
  RouterInject extends InjectProvidersMap = undefined,
  RouterInjectOnRequest extends InjectOnRequestMap = undefined,
  RouterPath extends z.ZodObject | undefined = undefined,
  Inject extends InjectProvidersMap = undefined,
  Properties extends object = object,
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  Methods extends MethodsMap = {},
  Expects extends InjectOnRequestMap = undefined,
>(
  options?: EndpointRouterOptions<
    RouterInject,
    RouterInjectOnRequest,
    RouterPath,
    Inject,
    Properties,
    Methods,
    GivenContext<RouterInject, Overriding<Expects, RouterInjectOnRequest, RouterInject>, RouterPath>
  > &
    Expecting<Expects>,
): EndpointRouter<
  RouterInject,
  // What it expects is among its handlers' parameters, under what it declares itself.
  Extract<Overriding<Expects, RouterInjectOnRequest, RouterInject>, InjectOnRequestMap>,
  RouterPath
> {
  return createLazily(getCallsite(), options);
}

async function registerRouter(made: MadeWith, router: Router): Promise<DynamicModule> {
  const { file: callsiteFile, options } = made;
  const { providers: shared, lineage, instance } = router;
  // A subrouter's place comes from its parent's, whether or not its parent is in the app; one
  // another lists, from that router's.
  const place = instance.placeAbove();
  const ownPlace = placeOf(
    { file: callsiteFile, site: made.site, order: instance.order },
    options,
    place,
    instance.placed?.listing,
  );
  assertGiven(made, router.context, instance.placed?.place.routerFile);
  if (options?.description) {
    // Of the namespace its endpoints are in, which a router with a description has.
    sharedState.descriptions.set(ownPlace.namespaceChain.join('/'), options.description);
  }
  // From here on, what the routers under it read.
  instance.registeredAs(ownPlace);
  const { endpoints, nestedModules, found } = await loadRouter(ownPlace, made.listed);

  const allEndpoints: Type[] = [...endpoints, ...nestedModules.flatMap(endpointsUnder)];
  // Guards and interceptors apply to every endpoint in the subtree, the outermost router's
  // first. A router under this one, a subrouter or one its `externalRouters` lists, applies
  // this one's with its own, its whole lineage, whether this one is in the app or not: this
  // one applies them to its own endpoints.
  for (const ep of endpoints) {
    applyLineage(ep, lineage);
  }

  const lineageMiddleware = instance.middleware();
  const basePath = ownPlace.basePath;

  // `subrouter()` has been called on this router by now, if it is to be before an app has
  // it: by a router file this one found and loaded above, or one evaluated before.
  //
  // Its members are in a module apart from its endpoints, which the router's own module and
  // the routers under it import: NestJS then starts the router before both. Its providers
  // are apart with them, for what the members inject.
  const membersApart = instance.members.any;
  // The router above, its parent or the one that lists it.
  const orderAbove = place?.order;
  importInto(instance.order, orderAbove);
  if (membersApart) {
    importInto(instance.module(), orderAbove);
    importInto(instance.order, instance.module());
  }

  class RouterModule implements NestModule {
    constructor(
      @Inject(ModulesContainer) private readonly modules: ModulesContainer,
      @Inject(ApplicationConfig) private readonly config: ApplicationConfig,
      @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    ) {}

    // Called once for each app, as it starts: what it applies is for that app.
    configure(consumer: MiddlewareConsumer) {
      const { modules, config } = this;
      const adapter = this.adapterHost.httpAdapter;
      const routes = appRoutes(modules);
      warnOfRouteOrder(routes, config, adapter);
      applyRouterMiddleware(
        consumer,
        { modules, config, adapter, routes },
        { basePath, endpoints: allEndpoints, lineage: lineageMiddleware },
      );
    }
  }
  Module({})(RouterModule);
  instance.ownModule = RouterModule;
  routerFolders.set(RouterModule, ownPlace.folder);
  // After the router above it, and after its own members.
  const before = [
    ...(membersApart ? [instance.module()] : []),
    ...(orderAbove ? [orderAbove] : []),
  ];
  const watched = { directory: ownPlace.folder, near: callsiteFile };

  const module = {
    module: RouterModule,
    providers: [
      appOfRouter,
      hooksAreCalled,
      // The top of a tree, which no router is above: its folder no other router's is over.
      ...(place ? [] : topLevelRouterProviders(watched)),
      // One another lists has a folder of its own too, which that router's is not over.
      ...(instance.placed ? [watching(watched)] : []),
    ],
    controllers: endpoints,
    [SUBTREE]: { endpoints: allEndpoints, found } satisfies RouterSubtree,
  };
  if (shared.wanted || membersApart) {
    // Its providers are in the module its subrouters import, so both have the same
    // instances; and where its members are, for what they inject.
    return {
      ...module,
      imports: [...shared.inherited(), ...before, ...nestedModules],
    } as DynamicModule;
  }
  // Its providers and imports are its own module's, as in any NestJS module.
  shared.keptBy = RouterModule;
  return {
    ...module,
    imports: [
      ...(options?.imports ?? []),
      ...(shared.above()?.inherited() ?? []),
      ...before,
      ...nestedModules,
    ],
    providers: [...shared.own, ...module.providers],
  } as DynamicModule;
}
