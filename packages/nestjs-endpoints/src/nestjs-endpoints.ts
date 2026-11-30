import path from 'node:path';
import { DynamicModule, Module } from '@nestjs/common';
import { rootProviders } from './app-root';
import type { ClientsOption } from './codegen/clients';
import { sourceDirectoryOf } from './compiled-source';
import { type EndpointRouter, foundNothing } from './endpoint-router';
import { failure } from './failure';
import { getCallsiteFile } from './helpers';
import { hooksAreCalled } from './hook-scopes';
import { LazyPromise } from './lazy-promise';
import { logger } from './logger';
import { ANOTHER_VERSION, handleOf, isRouter, isRouterOfAnotherVersion } from './router-handle';
import { shown, shownSource } from './routing-files';
import { unservedEndpointsWarning } from './unserved-endpoints';

export interface NestjsEndpointsOptions {
  /**
   * The app's root router: a router made with `router()`, imported from its file.
   *
   * ```ts
   * import router from './endpoints/router.js';
   *
   * NestjsEndpoints.forRoot({ router });
   * ```
   */
  router?: EndpointRouter<any, any, any>;
  /**
   * Watches the app's endpoint folders, so that `node --watch` restarts the
   * app when an endpoint file is added or removed. `nest start --watch` does
   * that by itself. Off by default.
   */
  watch?: boolean;
  /**
   * The clients generated from the app's endpoints: a list, or a function
   * that returns one. `nestjs-endpoints generate` writes them, and so does
   * the app once it listens, unless `generateClientsOnStart` is off.
   */
  clients?: ClientsOption;
  /**
   * Whether the app writes its `clients` once it listens, each when what it
   * is generated from changed. Defaults to on when `NODE_ENV` is `development`
   * or unset. `clients` given as a function is not called when it is off.
   */
  generateClientsOnStart?: boolean;
  /**
   * Whether the app warns, as it starts, of each endpoint file in the folder of the file that
   * calls `forRoot` (and below) that no router of the app serves: one outside its router's
   * folder, or one of a router the app doesn't have. Defaults to on when `NODE_ENV` is
   * `development` or unset, as `generateClientsOnStart` does: otherwise the app doesn't look.
   */
  warnOfUnservedEndpoints?: boolean;
}

/**
 * Sets nestjs-endpoints up for an app, once, in its root module.
 */
export class NestjsEndpoints {
  /**
   * The module that sets the app up: its root router, its clients, and whether it watches its
   * endpoint folders.
   */
  static forRoot(options: NestjsEndpointsOptions = {}): Promise<DynamicModule> {
    // The app's module: the folder of endpoint files it looks through for one no router serves.
    const appFile = getCallsiteFile();
    const { router } = options;
    if (router !== undefined) {
      if (isRouterOfAnotherVersion(router)) {
        throw failure(`NestjsEndpoints.forRoot({ router }) is given ${ANOTHER_VERSION}`);
      }
      if (!isRouter(router)) {
        throw failure(
          'NestjsEndpoints.forRoot({ router }) takes a router made with ' +
            'router(), imported from its file.',
        );
      }
      const { file, parent } = handleOf(router);
      if (parent) {
        throw failure(
          `NestjsEndpoints.forRoot() is given the router of ` +
            `${shownSource(file)}, which is a subrouter of ${shownSource(parent)}: forRoot ` +
            'takes the top of a tree, made with router().',
        );
      }
    }
    const root = {
      watch: options.watch ?? false,
      clients: options.clients,
      generateClientsOnStart: options.generateClientsOnStart ?? inDevelopment(),
    };
    class RootModule {}
    Module({})(RootModule);
    // Loaded as NestJS awaits it, after the app's import graph, as the router itself is.
    return new LazyPromise(async () => {
      const imports = router ? [await router] : [];
      // The app's root is where a new project's first endpoint file goes: a folder with nothing
      // in it, or misnamed files, would otherwise be an app that starts and answers 404.
      if (router && foundNothing(imports[0]!)) {
        const { file } = handleOf(router);
        logger.warn(
          `No endpoint files found in ${shown(sourceDirectoryOf(path.dirname(file), file))}.`,
        );
      }
      return {
        module: RootModule,
        imports,
        providers: [
          ...rootProviders(root),
          hooksAreCalled,
          ...((options.warnOfUnservedEndpoints ?? inDevelopment())
            ? [unservedEndpointsWarning(appFile)]
            : []),
        ],
      };
    });
  }
}

/**
 * Whether the app runs in development, where it does what helps while one writes it, and a
 * deployment does none of it: `nest start` sets no `NODE_ENV`; Jest and Vitest set `test`, and a
 * deployment most often `production`.
 */
function inDevelopment(): boolean {
  return (process.env.NODE_ENV ?? 'development') === 'development';
}
