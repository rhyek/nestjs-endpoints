import { mapKeywords, refName } from './json-refs';

/**
 * A copy of `value` with every `$ref` replaced by the schema of `named` it names, so that it
 * stands alone. `operationId` names the operation in the errors.
 */
export function inlineRefs(
  value: unknown,
  named: Record<string, unknown>,
  operationId: string,
): unknown {
  return resolveRefs(named, value, operationId, []);
}

/**
 * A copy of `value` with every `$ref` replaced by the schema it names.
 * Keywords beside a `$ref` (OpenAPI 3.1 allows them) win over the referenced
 * schema's. `chain` holds the refs being resolved on the way here, so a schema
 * that refers back to itself is reported instead of followed forever; the
 * same schema reached twice side by side is fine.
 */
function resolveRefs(
  named: Record<string, unknown>,
  value: unknown,
  operationId: string,
  chain: readonly string[],
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => resolveRefs(named, item, operationId, chain));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const { $ref: ref, ...rest } = value as Record<string, unknown>;
  const siblings = mapKeywords(
    rest,
    (item) => resolveRefs(named, item, operationId, chain),
    copyData,
  );
  if (typeof ref !== 'string') {
    return siblings;
  }
  if (chain.includes(ref)) {
    throw new Error(
      `The request schema of operation "${operationId}" refers back to itself (${[...chain, ref].join(' → ')}), so it cannot be written out as self-contained JSON Schema.`,
    );
  }
  const name = refName(ref);
  if (name === undefined || !Object.hasOwn(named, name)) {
    throw new Error(
      `The request schema of operation "${operationId}" refers to ${ref}, which it has no schema of.`,
    );
  }
  return {
    ...(resolveRefs(named, named[name], operationId, [...chain, ref]) as object),
    ...siblings,
  };
}

/**
 * A data keyword, copied as it is, `$ref`-shaped values included. A `discriminator`'s `mapping`
 * names shared schemas by `$ref`, so it goes; the inlined members still say which value of
 * `propertyName` selects them.
 */
function copyData(key: string, item: unknown): unknown {
  if (key === 'discriminator' && item && typeof item === 'object') {
    const kept = { ...(item as Record<string, unknown>) };
    delete kept.mapping;
    return kept;
  }
  return structuredClone(item);
}
