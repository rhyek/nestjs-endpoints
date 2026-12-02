// First: it throws on a Node.js version the package doesn't support.
import './node-version';

export { router, type EndpointRouter, type EndpointRouterOptions } from './endpoint-router';
export { given } from './injections';
export type { EndpointBuilder, EndpointBuilders } from './endpoint-builders';
export { decorated } from './injections';
export { ZodValidationException, ZodSerializationException } from './exceptions';
export { ApiParams, ApiQueries } from './helpers';
export { setupCodegen } from './codegen/setup';
export type { ClientOptions, ClientsOption } from './codegen/clients';
export type { ListedRouter, RegisteredRouter } from './router-options';
export type { AsyncInterceptor, Register } from './async-interceptor';
export { NestjsEndpoints, type NestjsEndpointsOptions } from './nestjs-endpoints';
