import type { EndpointDescriptor } from '../descriptors';
import { eachRef, escapePointerToken, refName, refPrefix, refTo } from '../json-refs';
import type { JsonSchema } from '../zod-to-openapi';
import { type OpenApiDocument, operationOf } from './document';

/**
 * What zod emits through `toJsonSchema`, and the annotations `.meta()` can add (as well as any
 * `x-*` key): what `@kubb/adapter-oas` reads. Any other keyword fails generation: the
 * generator ignores a keyword it doesn't know, so a keyword that shapes the value would vanish
 * from the client.
 */
const acceptedKeywords = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'propertyNames',
  'items',
  'prefixItems',
  'anyOf',
  'oneOf',
  'allOf',
  'enum',
  'const',
  'not',
  'format',
  'pattern',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'minProperties',
  'maxProperties',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'default',
  'description',
  'examples',
  'deprecated',
  'readOnly',
  'writeOnly',
  'title',
  'example',
  '$comment',
  'contentEncoding',
  'contentMediaType',
  'discriminator',
  '$ref',
]);

const jsonTypes = new Set(['string', 'number', 'integer', 'boolean', 'null', 'object', 'array']);

/** Formats that give a schema without a `type` one of its own. */
const typedFormats = new Set([
  'date-time',
  'date',
  'time',
  'int64',
  'uint64',
  'uuid',
  'email',
  'idn-email',
  'uri',
  'uri-reference',
  'url',
  'ipv4',
  'ipv6',
  'hostname',
  'idn-hostname',
  'binary',
  'byte',
  'int32',
  'float',
  'double',
]);

/** Keywords that constrain a value only alongside a `type`. */
const typelessKeywords = [
  'format',
  'multipleOf',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minItems',
  'maxItems',
  'minProperties',
  'maxProperties',
  'required',
  'propertyNames',
  'additionalProperties',
];

/** Keywords that tell what a schema without a `type` is. */
const shapingKeywords = [
  '$ref',
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  'const',
  'enum',
  'properties',
  'items',
  'prefixItems',
  'minLength',
  'maxLength',
  'pattern',
  'minimum',
  'maximum',
];

function isObject(value: unknown): value is JsonSchema {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Where a schema is: the operation an error names, and the JSON pointer within it. */
type At = { operationId: string; pointer: string };

function fail(at: At, message: string): never {
  throw new Error(`${message} in operation "${at.operationId}" at ${at.pointer}`);
}

/** Refuses a schema, or one inside it, that a client could not have as it is. */
function check(schema: unknown, at: At): void {
  if (!isObject(schema)) {
    fail(at, `Expected a JSON Schema object, got ${JSON.stringify(schema)}`);
  }
  for (const key of Object.keys(schema)) {
    if (!acceptedKeywords.has(key) && !key.startsWith('x-')) {
      fail(at, `Unsupported JSON Schema keyword "${key}"`);
    }
  }
  for (const type of Array.isArray(schema.type) ? schema.type : [schema.type]) {
    if (type !== undefined && !jsonTypes.has(type as string)) {
      fail(at, `Unsupported JSON Schema type ${JSON.stringify(type)}`);
    }
  }
  if (schema.not !== undefined && !(isObject(schema.not) && Object.keys(schema.not).length === 0)) {
    fail(at, 'Unsupported JSON Schema keyword "not" (only `not: {}`)');
  }
  if (
    schema.$ref !== undefined &&
    !(typeof schema.$ref === 'string' && refName(schema.$ref) !== undefined)
  ) {
    fail(at, `Unsupported $ref ${JSON.stringify(schema.$ref)} (only ${refPrefix}…)`);
  }
  const untyped =
    schema.type === undefined &&
    !shapingKeywords.some((keyword) => keyword in schema) &&
    !(typeof schema.format === 'string' && typedFormats.has(schema.format)) &&
    !isObject(schema.additionalProperties) &&
    schema.additionalProperties !== true;
  const lost = untyped ? typelessKeywords.find((keyword) => keyword in schema) : undefined;
  if (lost) {
    fail(at, `JSON Schema keyword "${lost}" needs a "type"`);
  }

  const inside = (value: unknown, ...tokens: (string | number)[]) =>
    check(value, {
      ...at,
      pointer: [at.pointer, ...tokens.map((token) => escapePointerToken(String(token)))].join('/'),
    });
  for (const [name, property] of Object.entries((schema.properties ?? {}) as JsonSchema)) {
    inside(property, 'properties', name);
  }
  for (const keyword of ['allOf', 'anyOf', 'oneOf', 'prefixItems'] as const) {
    ((schema[keyword] ?? []) as unknown[]).forEach((member, i) => inside(member, keyword, i));
  }
  for (const keyword of ['items', 'additionalProperties', 'propertyNames'] as const) {
    if (isObject(schema[keyword])) {
      inside(schema[keyword], keyword);
    }
  }
}

type Parameter = { schema?: unknown };
type Media = { schema?: unknown };
type Response = { content?: Record<string, Media>; headers?: Record<string, Parameter> };

/**
 * Refuses a schema of a client's document that the client could not have as it is: a keyword
 * the generator ignores, a `type` JSON has none of, a `not` of anything, a `$ref` outside the
 * document's components or to a component it doesn't have. Its operations' parameters, bodies
 * and responses are checked where the document has them; then each component they reach, once,
 * named after the first endpoint that reaches it. The error names the endpoint and the pointer.
 */
export function checkClientSchemas(
  document: OpenApiDocument,
  descriptors: readonly EndpointDescriptor[],
): void {
  const components = document.components?.schemas ?? {};
  const checked = new Set<string>();
  for (const descriptor of descriptors) {
    const { operationId, url, method } = descriptor;
    const operation = operationOf(document, descriptor) as {
      parameters?: Parameter[];
      requestBody?: { content?: Record<string, Media> };
      responses?: Record<string, Response>;
    };
    const at = (...tokens: (string | number)[]) => ({
      operationId,
      pointer: ['#/paths', url, method, ...tokens]
        .map((token, i) => (i === 0 ? token : escapePointerToken(String(token))))
        .join('/'),
    });
    const roots: unknown[] = [];
    const root = (schema: unknown, ...tokens: (string | number)[]) => {
      if (schema !== undefined) {
        check(schema, at(...tokens));
        roots.push(schema);
      }
    };
    (operation.parameters ?? []).forEach((p, i) => root(p.schema, 'parameters', i, 'schema'));
    for (const [type, media] of Object.entries(operation.requestBody?.content ?? {})) {
      root(media.schema, 'requestBody', 'content', type, 'schema');
    }
    for (const [status, response] of Object.entries(operation.responses ?? {})) {
      for (const [type, media] of Object.entries(response.content ?? {})) {
        root(media.schema, 'responses', status, 'content', type, 'schema');
      }
      for (const [name, header] of Object.entries(response.headers ?? {})) {
        root(header.schema, 'responses', status, 'headers', name, 'schema');
      }
    }
    const visit = (name: string) => {
      if (checked.has(name)) {
        return;
      }
      const at = { operationId, pointer: refTo(name) };
      if (!Object.hasOwn(components, name)) {
        fail(at, 'A $ref to a component the document does not have');
      }
      checked.add(name);
      check(components[name], at);
      eachRef(components[name], visit);
    };
    eachRef(roots, visit);
  }
}
