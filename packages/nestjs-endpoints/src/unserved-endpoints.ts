// The warning of an endpoint file no router of an app serves: one outside the folders of the
// app's routers, as a file moved out of its router's folder, or one whose router the app doesn't
// have, as a root router left out of `forRoot`. Nothing imports such a file, so only a look at the
// app's folder finds it.

import path from 'node:path';
import type { Provider } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { sourceGoneFilter } from './compiled-source';
import { routerFoldersIn } from './endpoint-router';
import { logger } from './logger';
import { isWithin } from './path-within';
import { isEndpointFileName, scanRoutingFiles, shownSource } from './routing-files';

/**
 * A provider of the app's root that warns, as the app starts, of each endpoint file in the folder
 * of `appFile` (the file that calls `forRoot`, and the folders below it) that is in the folder of
 * none of the app's routers.
 */
export function unservedEndpointsWarning(appFile: string): Provider {
  return {
    provide: Symbol('nestjs-endpoints:unserved-endpoints'),
    inject: [ModulesContainer],
    useFactory: (modules: ModulesContainer) => {
      const folders = routerFoldersIn(modules);
      const appFolder = path.dirname(appFile);
      const isSourceGone = sourceGoneFilter(appFile);
      for (const rel of scanRoutingFiles(appFolder)) {
        const file = path.join(appFolder, rel);
        if (
          isEndpointFileName(path.basename(file)) &&
          !isSourceGone(file) &&
          !folders.some((folder) => isWithin(file, folder))
        ) {
          logger.warn(
            `${shownSource(file)} is in the folder of no router of this app, so it serves ` +
              'nothing: a router serves the endpoint files in its folder and the folders below ' +
              'it. Move it into the folder of the router it is built with, or give the app ' +
              "that router: NestjsEndpoints.forRoot({ router }) for the app's root.",
          );
        }
      }
    },
  };
}
