import type { EndpointDescriptor } from '../descriptors';
import { operationParts, SWAGGER_DEFAULTS } from '../operation';
import { reachableSchemas, rootsOf, type SharedSchemas } from '../shared-schemas';
import type { JsonSchema } from '../zod-to-openapi';

/** An OpenAPI 3.1 document, as far as codegen reads one. */
export type OpenApiDocument = {
  openapi: string;
  info: JsonSchema;
  paths: Record<string, Record<string, JsonSchema>>;
  components?: { schemas?: Record<string, JsonSchema> } & JsonSchema;
} & JsonSchema;

const json = 'application/json';

/**
 * The OpenAPI document one client is generated from: an operation for each of the client's
 * endpoints, in their order, at an endpoint's first URI version, and the shared schemas they
 * reach as its components. For endpoints with no `@nestjs/swagger` decorators of their own, at
 * one URI version each, it is what an app's own document has of them, as
 * `SwaggerModule.createDocument()` builds it while the app is the newest in the process, but for
 * the two rewrites `@nestjs/swagger` makes of a schema it is given: here a literal is a `const`,
 * and every example of `examples` is kept.
 */
export function clientDocument(
  descriptors: readonly EndpointDescriptor[],
  shared: SharedSchemas,
): OpenApiDocument {
  const paths: OpenApiDocument['paths'] = {};
  for (const descriptor of descriptors) {
    (paths[descriptor.url] ??= {})[descriptor.method] = operation(descriptor, shared);
  }
  const roots = descriptors.flatMap((d) => rootsOf(d, shared.renamed));
  return {
    openapi: '3.1.1',
    info: structuredClone(SWAGGER_DEFAULTS.info),
    paths,
    components: { schemas: structuredClone(reachableSchemas(roots, shared)) },
  };
}

/** The operation of an endpoint, as the endpoint declares it: none of what its decorators add. */
function operation(d: EndpointDescriptor, shared: SharedSchemas): JsonSchema {
  const { operation, extensions, parameters, body, response } = operationParts(d, shared.renamed);
  return structuredClone({
    ...operation,
    ...Object.fromEntries(extensions),
    parameters,
    ...(body && {
      requestBody: {
        ...(body.description !== undefined && { description: body.description }),
        required: body.required,
        content: { [json]: { schema: body.schema } },
      },
    }),
    responses: {
      [response.status]: {
        description: response.description,
        ...(response.schema && { content: { [json]: { schema: response.schema } } }),
      },
    },
  });
}

/** The operation of an endpoint in its client's document. */
export function operationOf(document: OpenApiDocument, descriptor: EndpointDescriptor): JsonSchema {
  return document.paths[descriptor.url][descriptor.method];
}
