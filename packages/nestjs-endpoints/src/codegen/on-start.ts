import type { Server } from 'node:http';
import type { Provider } from '@nestjs/common';
import { ApplicationConfig, HttpAdapterHost, ModulesContainer } from '@nestjs/core';
import { logger } from '../logger';
import { shown } from '../routing-files';
import { ClientsOption, generateClients, resolveClients } from './clients';

/**
 * A provider of the app's root that writes its `clients` once the app listens: with what the
 * app was given after it was created, such as a global prefix, and when a page that the new
 * client reloads finds the API up. An app that never listens writes none. What `clients` are is
 * read as the app starts, so a `clients` that fails fails the start; a client that fails to be
 * written is logged, as the app is up by then.
 */
export function clientsOnStart(clients: ClientsOption): Provider {
  return {
    provide: Symbol('nestjs-endpoints:clients-on-start'),
    inject: [ModulesContainer, ApplicationConfig, HttpAdapterHost],
    useFactory: (modules: ModulesContainer, config: ApplicationConfig, host: HttpAdapterHost) => {
      let server: Pick<Server, 'listening' | 'once' | 'off'> | undefined;
      let writing: Promise<void> | undefined;
      let write: (() => void) | undefined;
      return {
        async onApplicationBootstrap() {
          const resolved = await resolveClients(clients, 'NestjsEndpoints.forRoot()');
          server = host.httpAdapter?.getHttpServer() as typeof server;
          if (typeof server?.once !== 'function') {
            return;
          }
          write = () => {
            write = undefined;
            writing = generateClients({ modules, config }, resolved, {
              by: 'NestjsEndpoints.forRoot',
            }).then(
              (written) => {
                for (const { type, outputFile } of written) {
                  logger.log(`Generated the ${type} client ${shown(outputFile)}`);
                }
              },
              (error: unknown) => {
                logger.error(error instanceof Error ? error.message : String(error));
              },
            );
          };
          if (server.listening) {
            write();
          } else {
            server.once('listening', write);
          }
        },
        // An app that closes without having listened writes nothing, and one that is writing
        // finishes first.
        async beforeApplicationShutdown() {
          if (write) {
            server?.off('listening', write);
          }
          await writing;
        },
      };
    },
  };
}
