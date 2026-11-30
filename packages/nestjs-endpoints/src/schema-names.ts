import type { SchemaIo } from './zod-to-openapi';

/**
 * What the name of a schema of one direction ends in: an endpoint's `input` is `<Operation>Input`
 * and its `output` `<Operation>Output`, and a shared schema whose output differs from its input
 * has an output twin, `<id>Output`.
 */
export const SCHEMA_SUFFIXES = {
  input: 'Input',
  output: 'Output',
} as const satisfies Record<SchemaIo, string>;

/** `name` with the suffix of `io`: `CreateUserInput`, `UserOutput`. */
export function schemaName(name: string, io: SchemaIo): string {
  return name + SCHEMA_SUFFIXES[io];
}
