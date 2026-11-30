import type { EndpointDescriptor } from './descriptors';
import { eachRef, rewriteRefs } from './json-refs';
import { schemaName } from './schema-names';
import { sortedCopy } from './sorted-copy';
import type { JsonSchema } from './zod-to-openapi';

export type SharedSchemas = {
  /** Every component name → schema, with output `$ref`s rewritten. */
  schemas: Record<string, JsonSchema>;
  /** Ids that have an output twin: id → `<id>Output`. */
  renamed: ReadonlyMap<string, string>;
};

function canonical(value: unknown): string {
  return JSON.stringify(sortedCopy(value));
}

/**
 * A deep copy of `value` without `additionalProperties: false`. zod closes
 * every object it converts for output, and never one for input unless it is
 * `.strict()`, so the two directions of one id are compared without it.
 */
function withoutClosedObjects(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withoutClosedObjects);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k, v]) => !(k === 'additionalProperties' && v === false))
        .map(([k, v]) => [k, withoutClosedObjects(v)]),
    );
  }
  return value;
}

type Found = { schema: JsonSchema; canon: string; operationId: string };

function gather(
  into: Map<string, Found>,
  components: Record<string, JsonSchema>,
  operationId: string,
  direction: 'input' | 'output',
) {
  for (const [name, schema] of Object.entries(components)) {
    const canon = canonical(schema);
    const seen = into.get(name);
    if (!seen) {
      into.set(name, { schema, canon, operationId });
    } else if (seen.canon !== canon) {
      throw new Error(
        `Schema id "${name}" names two different ${direction} schemas: ` +
          `used by "${seen.operationId}" and by "${operationId}". ` +
          `Give one of them a different .meta({ id }).`,
      );
    }
  }
}

/** A deep copy of `value` with `$ref`s to renamed ids pointing at their twin. */
export function rewriteOutputRefs<T>(value: T, renamed: ReadonlyMap<string, string>): T {
  return rewriteRefs(value, (name) => renamed.get(name));
}

/**
 * Merges the components of every descriptor into one set. An id whose input
 * and output conversions differ is two schemas: `<id>` and `<id>Output`. A
 * difference in `additionalProperties: false` alone is not one: the id is one
 * schema, its input conversion.
 */
export function mergeSharedSchemas(descriptors: EndpointDescriptor[]): SharedSchemas {
  const inputs = new Map<string, Found>();
  const outputs = new Map<string, Found>();
  for (const d of descriptors) {
    if (d.path) {
      gather(inputs, d.path.components, d.operationId, 'input');
    }
    if (d.query) {
      gather(inputs, d.query.components, d.operationId, 'input');
    }
    if (d.headers) {
      gather(inputs, d.headers.components, d.operationId, 'input');
    }
    if (d.input) {
      gather(inputs, d.input.components, d.operationId, 'input');
    }
    if (d.output) {
      gather(outputs, d.output.components, d.operationId, 'output');
    }
  }

  // A schema that refers to a renamed id differs from its input twin once
  // the refs are rewritten, so renaming repeats until nothing changes.
  const renamed = new Map<string, string>();
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, out] of outputs) {
      const inp = inputs.get(name);
      if (!inp || renamed.has(name)) {
        continue;
      }
      if (
        canonical(withoutClosedObjects(rewriteOutputRefs(out.schema, renamed))) !==
        canonical(withoutClosedObjects(inp.schema))
      ) {
        renamed.set(name, schemaName(name, 'output'));
        changed = true;
      }
    }
  }

  for (const [name, twin] of renamed) {
    if (inputs.has(twin) || outputs.has(twin)) {
      throw new Error(
        `Schema id "${name}" differs between input and output, so its ` +
          `output schema is named "${twin}", which is already the id of ` +
          `another schema. Give one of "${name}" and "${twin}" a different ` +
          `.meta({ id }).`,
      );
    }
  }

  // Inputs first, then outputs and twins; an id equal in both directions is
  // written once, as its input.
  const schemas: Record<string, JsonSchema> = {};
  for (const [name, inp] of inputs) {
    schemas[name] = inp.schema;
  }
  for (const [name, out] of outputs) {
    const key = renamed.get(name) ?? name;
    if (Object.hasOwn(schemas, key)) {
      continue;
    }
    schemas[key] = rewriteOutputRefs(out.schema, renamed);
  }
  return { schemas, renamed };
}

/**
 * An operation's own schemas (input, parameters, headers, responses), whose `$ref`s
 * lead to the shared schemas it uses; output refs point at renamed twins.
 */
export function rootsOf(d: EndpointDescriptor, renamed: SharedSchemas['renamed']) {
  return [
    d.input?.json,
    d.path?.json,
    ...d.pathParams.map((p) => p.schema),
    d.query?.json,
    ...(d.query?.parameters ?? []).map((q) => q.schema),
    d.headers?.json,
    ...(d.headers?.parameters ?? []).map((h) => h.schema),
    d.output && rewriteOutputRefs(d.output.json, renamed),
  ].filter((r) => r !== undefined);
}

/** The shared schemas `roots` refer to, directly or through other schemas. */
export function reachableSchemas(
  roots: unknown[],
  shared: SharedSchemas,
): Record<string, JsonSchema> {
  const found: Record<string, JsonSchema> = {};
  const queue = new Set<string>();
  eachRef(roots, (name) => queue.add(name));
  for (const name of queue) {
    const schema = shared.schemas[name];
    if (!schema || name in found) {
      continue;
    }
    found[name] = schema;
    eachRef(schema, (name) => queue.add(name));
  }
  return found;
}
