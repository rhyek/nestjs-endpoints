/**
 * `$ref`s to a document's components, and the JSON Schema trees that hold them. A component's
 * name is a JSON pointer token in a `$ref` (RFC 6901): `#/components/schemas/a~1b` names `a/b`,
 * and `#/components/schemas/a~0b` names `a~b`.
 */
import type { JsonSchema } from './zod-to-openapi';

/** Where every `$ref` zod emits points: `#/components/schemas/<id>`. */
export const refPrefix = '#/components/schemas/';

/** `token` as one token of a JSON pointer: `~` as `~0`, `/` as `~1`. */
export function escapePointerToken(token: string): string {
  return token.replaceAll('~', '~0').replaceAll('/', '~1');
}

/** The name of the component `ref` points at, or `undefined` for a `$ref` to anything else. */
export function refName(ref: string): string | undefined {
  return ref.startsWith(refPrefix)
    ? ref.slice(refPrefix.length).replaceAll('~1', '/').replaceAll('~0', '~')
    : undefined;
}

/** The `$ref` to the component `name`. */
export function refTo(name: string): string {
  return refPrefix + escapePointerToken(name);
}

/**
 * Keywords whose value is data, not a schema: a `$ref`-shaped value in one is not a ref. A
 * `discriminator`'s `mapping` names schemas by `$ref`, but as values of its own, not as `$ref`s.
 */
const dataKeywords = new Set(['const', 'default', 'enum', 'example', 'examples', 'discriminator']);

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The values inside keyword `key` of a schema, `item`, that hold schemas. Property names are not
 * keywords: a property may be called `$ref` or `enum`.
 */
function schemasIn(key: string, item: unknown): unknown[] {
  if (dataKeywords.has(key)) {
    return [];
  }
  return key === 'properties' && item && typeof item === 'object' ? Object.values(item) : [item];
}

/**
 * A copy of `schema`, a schema object, keyword by keyword: `data` gives the copy of a data
 * keyword's value, and `inner` that of each value that holds schemas (a schema, an array of
 * them, or a map of names to them), each property of `properties` among them.
 */
export function mapKeywords(
  schema: Record<string, unknown>,
  inner: (value: unknown) => unknown,
  data: (key: string, value: unknown) => unknown,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(schema).map(([key, item]) => {
      if (dataKeywords.has(key)) {
        return [key, data(key, item)];
      }
      if (key === 'properties' && item && typeof item === 'object') {
        return [
          key,
          Object.fromEntries(Object.entries(item).map(([name, value]) => [name, inner(value)])),
        ];
      }
      return [key, inner(item)];
    }),
  );
}

/** Calls `found` with the name of each component `value`, schemas or a schema, refers to. */
export function eachRef(value: unknown, found: (name: string) => void): void {
  if (Array.isArray(value)) {
    value.forEach((item) => eachRef(item, found));
  } else if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (key === '$ref' && typeof item === 'string') {
        const name = refName(item);
        if (name !== undefined) {
          found(name);
        }
      } else {
        schemasIn(key, item).forEach((inner) => eachRef(inner, found));
      }
    }
  }
}

/** A deep copy of `value`, as JSON holds it. */
function copy(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(copy);
  }
  return value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]))
    : value;
}

/**
 * A deep copy of `value`, schemas or a schema, with each `$ref` to a component that `to` gives
 * another name pointing at that one.
 */
export function rewriteRefs<T>(value: T, to: (name: string) => string | undefined): T {
  if (Array.isArray(value)) {
    return value.map((item) => rewriteRefs(item, to)) as T;
  }
  if (!isObject(value)) {
    return value;
  }
  const out = mapKeywords(
    value,
    (item) => rewriteRefs(item, to),
    (_key, item) => copy(item),
  );
  if (typeof value.$ref === 'string') {
    const name = refName(value.$ref);
    const target = name === undefined ? undefined : to(name);
    if (target !== undefined) {
      out.$ref = refTo(target);
    }
  }
  return out as T;
}

/**
 * `schema` with its `$ref`s to `named` schemas followed, its own keywords
 * kept over the target's. A ref to nothing in `named`, or back to a schema
 * on the way, stays a ref.
 */
export function unalias(schema: JsonSchema, named: Record<string, JsonSchema>): JsonSchema {
  const seen = new Set<string>();
  let current = schema;
  while (typeof current.$ref === 'string') {
    const target = refName(current.$ref);
    if (target === undefined || seen.has(target) || !named[target]) {
      return current;
    }
    seen.add(target);
    const { $ref: _ref, ...own } = current;
    current = { ...named[target], ...own };
  }
  return current;
}
