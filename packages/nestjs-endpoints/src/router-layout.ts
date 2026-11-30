// Where a router is: the folder it looks in, its base path and its namespaces, from its own
// options and file and from the router above it.

import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import type { DynamicModule } from '@nestjs/common';
import { failure } from './failure';
import { isWithin } from './path-within';
import type { RouterOptions } from './router-options';
import { routerFileRegex, shownSource } from './routing-files';
import { joinRoute, namesPathParam, routerFolderSegments } from './url-segments';

/** Where a router is, as the routers and endpoints under it read it. */
export type RouterPlace = {
  /** The router's file. */
  routerFile: string;
  /** Where in its file the router is made, `line:column`: it tells the routers one file makes apart. */
  routerSite: string;
  /**
   * The folder of its file, the one it looks in. A subrouter's inferred base path continues
   * with its own folder's path from it.
   */
  folder: string;
  /**
   * Its base path, as `joinRoute` writes it: `''` at the root. A subrouter's inferred base path
   * continues it.
   */
  basePath: string;
  /**
   * Its namespace chain. A subrouter that declares its own `namespace` extends it; one without
   * a namespace has it as it is.
   */
  namespaceChain: string[];
  /**
   * A module that exports nothing, and imports the one with the router's lifecycle hooks: what
   * a router under it imports, so that NestJS starts this one first.
   */
  order: DynamicModule;
};

/** Where an endpoint is set up: its router's place, without NestJS's order. */
export type EndpointPlace = Omit<RouterPlace, 'order'>;

/**
 * The place of the router that is loading, while it imports its files: an endpoint defined then
 * waits for that router to set it up.
 */
export const loadingRouter = new AsyncLocalStorage<RouterPlace>();

/**
 * A namespace is a property of the generated clients: a word, or words joined by `-` or `_`.
 */
export const NAMESPACE_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;

export const notANamespaceName = (name: string) =>
  `"${name}", is not a name for a namespace: a name has letters, digits, "-" and "_", and ` +
  'starts with a letter.';

/**
 * How a router lists another in its `externalRouters`: with a base path in place of its own, or
 * none.
 */
export type Listing = { baseRoute?: string };

/** What a router's place is made from, of its options. */
type PlaceOptions = Pick<RouterOptions<any, any, any>, 'baseRoute' | 'namespace'>;

/**
 * Where a router is: the folder it looks in, its base path and its namespaces. From its own
 * options and file, and from the router above it, `above`: its parent, for one made with
 * `subrouter()`, or the router that lists it in `externalRouters`, which gives it `listed`. A
 * router made with `router()` that no router lists has none above it.
 */
export function placeOf(
  router: { file: string; site: string; order: DynamicModule },
  options: PlaceOptions | undefined,
  above: RouterPlace | undefined,
  listed?: Listing,
): RouterPlace {
  const { file } = router;
  // A router's folder is its file's, the one folder it looks in.
  const folder = path.dirname(file);
  const basePath = ((): string => {
    if (listed) {
      // Under the base path of the router that lists it: the path that router registers it
      // with, or else its own.
      return joinRoute(above?.basePath ?? '', listed.baseRoute ?? options?.baseRoute ?? '');
    }
    if (options?.baseRoute !== undefined) {
      return joinRoute(options.baseRoute);
    }
    if (above) {
      // A subrouter is at its folder's path from its parent's folder.
      if (!isWithin(folder, above.folder)) {
        throw failure(
          `${shownSource(file)} is a subrouter of ${shownSource(above.routerFile)} ` +
            "outside that router's folder, which gives a subrouter its base path. Move it " +
            'into a folder under its parent, or set its `baseRoute`.',
        );
      }
      const suffix = path.relative(above.folder, folder);
      return joinRoute(
        above.basePath,
        ...suffix.split(path.sep).filter(Boolean).flatMap(routerFolderSegments),
      );
    }
    // The top of a tree is at the root, unless its `baseRoute` says otherwise.
    return '';
  })();
  const chainAbove = above?.namespaceChain ?? [];
  /** A namespace `namespace: true` names, refused unless it is a name for one. */
  const checked = (name: string): string => {
    if (!NAMESPACE_NAME.test(name)) {
      throw failure(
        `${shownSource(file)}: its namespace, ${notANamespaceName(name)} Give ` +
          '`namespace` a string.',
      );
    }
    return name;
  };
  const ownNamespaceSegment = ((): string | null => {
    const ns = options?.namespace;
    if (ns === undefined || ns === false) {
      return null;
    }
    if (typeof ns === 'string') {
      return ns;
    }
    // `true` on the top of a tree: the last segment of its own base path, which the router that
    // lists it may give it; `root` at /.
    if (!above || listed) {
      return checked(lastSegment(listed?.baseRoute ?? options?.baseRoute ?? '') || 'root');
    }
    // `true` on a subrouter: the last segment of its `baseRoute` where it sets one, or else the
    // name of the folder of its router file.
    const fromBaseRoute =
      options?.baseRoute !== undefined ? lastSegment(options.baseRoute) : undefined;
    // A folder that names a path parameter names no group of operations.
    const folderName = path.basename(folder);
    const fromFolder =
      routerFileRegex.test(path.basename(file)) && !namesPathParam(folderName)
        ? folderName
        : undefined;
    const name = fromBaseRoute || fromFolder;
    if (!name) {
      throw failure(
        `${shownSource(file)}: \`namespace: true\` has no name to take. On a subrouter ` +
          "it takes the router's `baseRoute`, or else the name of the folder of its router " +
          'file, unless that folder names a path parameter. Give `namespace` a string.',
      );
    }
    return checked(name);
  })();
  const namespaceChain = ownNamespaceSegment ? [...chainAbove, ownNamespaceSegment] : chainAbove;
  return {
    routerFile: file,
    routerSite: router.site,
    folder,
    basePath,
    namespaceChain,
    order: router.order,
  };
}

/** The last segment of a route: `v1/shared` is `shared`; `''` at the root. */
function lastSegment(route: string): string {
  return joinRoute(route).split('/').at(-1)!;
}
