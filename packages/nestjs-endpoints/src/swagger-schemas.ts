import type { ModulesContainer } from '@nestjs/core';
import { type EndpointDescriptor, mountedEndpoints } from './descriptors';
import {
  mergeSharedSchemas,
  reachableSchemas,
  rootsOf,
  type SharedSchemas,
} from './shared-schemas';
import { sharedState } from './shared-state';
import type { ConvertedSchema, JsonSchema } from './zod-to-openapi';

// What an endpoint tells `@nestjs/swagger` about its schemas, for the OpenAPI document an app
// builds with `SwaggerModule.createDocument()`. Everything the document needs is in the metadata
// the endpoints carry.

/**
 * A schema as `@nestjs/swagger`'s decorators take one, in their `standardSchema` option: a
 * [Standard JSON Schema](https://standardschema.dev/json-schema) whose `$defs` are the
 * components it names, which `@nestjs/swagger` adds to the document's `components.schemas`.
 *
 * It is read when the document is built, not when the endpoint is defined: only then is it
 * known which other endpoints share its schemas.
 */
export type SwaggerSchema = {
  '~standard': {
    version: 1;
    vendor: string;
    jsonSchema: Record<'input' | 'output', () => JsonSchema>;
  };
};

/** The schema `read` converts, as a `SwaggerSchema`: read when the document is built. */
export function swaggerSchema(read: () => ConvertedSchema): SwaggerSchema {
  const convert = () => {
    const { json, components } = read();
    return { ...json, $defs: components };
  };
  return {
    '~standard': {
      version: 1,
      vendor: 'nestjs-endpoints',
      jsonSchema: { input: convert, output: convert },
    },
  };
}

const { swaggerApps } = sharedState;

/** Called by each endpoint as an app instantiates it, with that app's modules. */
export function instantiatedIn(modules: ModulesContainer) {
  if (!swaggerApps.known.has(modules)) {
    swaggerApps.known.add(modules);
    swaggerApps.created.push(new WeakRef(modules));
  }
}

/** Called when an endpoint is set up: what was read before then is stale. */
export function endpointSetUp() {
  swaggerApps.setups++;
}

type AppEndpoints = {
  /** What it was read from: the setups so far, and the app's module count. */
  version: string;
  endpoints: Map<unknown, EndpointDescriptor>;
  /** Merged when one of the app's endpoints is documented. */
  shared?: SharedSchemas;
};
const endpointsOfApp = new WeakMap<ModulesContainer, AppEndpoints>();

function appEndpoints(modules: ModulesContainer): AppEndpoints {
  const version = `${swaggerApps.setups}:${modules.size}`;
  let app = endpointsOfApp.get(modules);
  if (app?.version !== version) {
    const endpoints = new Map(
      Array.from(mountedEndpoints(modules), ({ cls, descriptor }) => [cls, descriptor]),
    );
    app = { version, endpoints };
    endpointsOfApp.set(modules, app);
  }
  return app;
}

/**
 * The shared schemas of the app `endpoint` is in: the newest one, when several apps in the
 * process mount it. Only that app's schemas are
 * merged, so a schema id that two endpoints of another app disagree on is that app's error
 * alone. An endpoint that no app has instantiated is documented by itself.
 */
function sharedSchemasOf(endpoint: unknown, descriptor: EndpointDescriptor): SharedSchemas {
  for (const modules of newestApps()) {
    const app = appEndpoints(modules);
    if (app.endpoints.has(endpoint)) {
      return (app.shared ??= mergeSharedSchemas([...app.endpoints.values()]));
    }
  }
  return mergeSharedSchemas([descriptor]);
}

/** The apps of the process still alive, newest first. */
function* newestApps(): Generator<ModulesContainer> {
  for (let i = swaggerApps.created.length - 1; i >= 0; i--) {
    const modules = swaggerApps.created[i].deref();
    if (modules) {
      yield modules;
    } else {
      swaggerApps.created.splice(i, 1);
    }
  }
}

/**
 * Documents one of an endpoint's schemas: `json`, given the ids whose output schema has a
 * name of its own, with every component the endpoint uses.
 */
export function endpointSwaggerSchema(
  endpoint: unknown,
  descriptor: () => EndpointDescriptor,
  json: (renamed: SharedSchemas['renamed']) => JsonSchema,
): SwaggerSchema {
  return swaggerSchema(() => {
    const shared = sharedSchemasOf(endpoint, descriptor());
    return {
      json: json(shared.renamed),
      components: reachableSchemas(rootsOf(descriptor(), shared.renamed), shared),
    };
  });
}
