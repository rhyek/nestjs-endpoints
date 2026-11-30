import { type Type, VersioningType } from '@nestjs/common';
// Not re-exported by `@nestjs/common`'s index.
import { MODULE_PATH, PATH_METADATA, VERSION_METADATA } from '@nestjs/common/constants.js';
import { ApplicationConfig, DiscoveryService, ModulesContainer } from '@nestjs/core';
// Not re-exported by `@nestjs/core`'s index; `@nestjs/swagger` builds the
// document's paths with the same factory.
import { RoutePathFactory } from '@nestjs/core/router/route-path-factory.js';
import type { EndpointKind } from './endpoint-fn';
import { type HttpMethod, httpMethods } from './http-methods';
import type { ObjectConversion } from './object-parameters';
import { sharedState } from './shared-state';
import { toOpenApiPath } from './url-params';
import type { ConvertedSchema, JsonSchema } from './zod-to-openapi';

/** What an endpoint's setup knows about it, for codegen to read. */
export type EndpointDescriptor = {
  operationId: string;
  /** Which builder defined it: `router.query()` or `router.mutation()`. */
  kind: EndpointKind;
  method: HttpMethod;
  /**
   * In `{param}` notation: `/recipes/{recipeId}/view`. `collectDescriptors`
   * adds the app's global prefix, a `RouterModule` module path and the URI
   * version.
   */
  url: string;
  /** The URL's `{param}`s in order, typed by the endpoint's `path`, else strings. */
  pathParams: { name: string; schema: JsonSchema }[];
  /** The `path` object's conversion, when the endpoint declares `path`. */
  path?: ConvertedSchema;
  /**
   * The `query` object's conversion (a ref when it has a `.meta({ id })`),
   * and its search parameters, one per property.
   */
  query?: ObjectConversion;
  /** The `headers` object's conversion, and its header parameters, one per property. */
  headers?: ObjectConversion;
  namespaceChain: string[];
  /** The tags of its operation: its router's, and its own. */
  tags: string[];
  /** Its operation's summary, when it declares one. */
  summary?: string;
  /** Its operation's description, when it declares one. */
  description?: string;
  /** The body: a ref to `<operationId>Input`, with the description of `input`. */
  input?: ConvertedSchema & { description?: string };
  /** The body of its success response, when it declares `output`, with its description. */
  output?: ConvertedSchema & { description?: string };
  /** The success status it answers: 200, or the one an `HttpCode` of its decorators sets. */
  status: number;
};

const { MountedEndpoint } = sharedState;

/** Marks the class of an endpoint a setup has mounted with its descriptor. */
export function mounted(cls: Type, descriptor: EndpointDescriptor): void {
  MountedEndpoint(descriptor)(cls);
}

/** The descriptor of an endpoint a setup has mounted; none for any other class. */
export function descriptorOf(cls: object): EndpointDescriptor | undefined {
  return Reflect.getMetadata(MountedEndpoint.KEY, cls) as EndpointDescriptor | undefined;
}

/**
 * The descriptors of the endpoints mounted in an app's `modules`, by path then method.
 * Paths are the ones the app serves, built as the OpenAPI document builds
 * them: under the global prefix (unless it excludes the route), the module
 * path a `RouterModule` mounts the module under, and the URI version. An
 * endpoint served under several paths (several URI versions) takes the
 * first. Plain controllers carry no descriptor and are skipped.
 */
export function collectDescriptors(
  modules: ModulesContainer,
  config: ApplicationConfig,
): EndpointDescriptor[] {
  const globalPrefix = config.getGlobalPrefix().replace(/\/$/, '');
  const versioningOptions = config.getVersioning();
  const routePaths = new RoutePathFactory(config);
  const descriptors: EndpointDescriptor[] = [];
  for (const { module, cls, descriptor } of mountedEndpoints(modules)) {
    const modulePath: string | undefined =
      Reflect.getMetadata(MODULE_PATH + modules.applicationId, module.metatype) ??
      Reflect.getMetadata(MODULE_PATH, module.metatype);
    const [routePath] = routePaths.create(
      {
        ctrlPath: Reflect.getMetadata(PATH_METADATA, cls) as string,
        methodPath: '',
        modulePath,
        globalPrefix,
        versioningOptions,
        methodVersion: Reflect.getMetadata(VERSION_METADATA, cls.prototype.handler),
        controllerVersion:
          versioningOptions?.type === VersioningType.URI
            ? (Reflect.getMetadata(VERSION_METADATA, cls) ?? versioningOptions.defaultVersion)
            : undefined,
      },
      httpMethods[descriptor.method].requestMethod,
    );
    // The descriptor's own URL is in OpenAPI's form already.
    const url = routePath === undefined ? descriptor.url : toOpenApiPath(routePath);
    descriptors.push({ ...descriptor, url });
  }
  return descriptors.sort((a, b) => compare(a.url, b.url) || compare(a.method, b.method));
}

/**
 * The endpoints mounted in an app's `modules`, each once, with the first module that mounts
 * it: one descriptor per class, as the SDK has one function per operation.
 */
export function* mountedEndpoints(modules: ModulesContainer) {
  const discovery = new DiscoveryService(modules);
  const seen = new Set<unknown>();
  // One wrapper for each module that mounts an endpoint, in the order NestJS scanned them.
  for (const wrapper of discovery.getControllers({ metadataKey: MountedEndpoint.KEY })) {
    const cls = wrapper.metatype as Type;
    const descriptor = discovery.getMetadataByDecorator(MountedEndpoint, wrapper);
    if (descriptor && wrapper.host && !seen.has(cls)) {
      seen.add(cls);
      yield { module: wrapper.host, cls, descriptor };
    }
  }
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The descriptors whose top-level namespace is in `namespaces`; all of them
 * when `namespaces` is `undefined`.
 */
export function filterDescriptors(
  descriptors: EndpointDescriptor[],
  namespaces: string[] | undefined,
): EndpointDescriptor[] {
  if (namespaces === undefined) {
    return descriptors;
  }
  const allowed = new Set(namespaces);
  return descriptors.filter((d) => {
    const top = d.namespaceChain[0];
    return top !== undefined && allowed.has(top);
  });
}
