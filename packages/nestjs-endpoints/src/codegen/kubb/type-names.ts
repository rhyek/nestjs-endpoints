import { ast, type Macro, type OperationNode, type SchemaNode } from '@kubb/ast';
import type { ResolverPatch } from '@kubb/kit';
import type { ResolverTs } from '@kubb/plugin-ts';
import { refName, refTo } from '../../json-refs';
import { SCHEMA_SUFFIXES } from '../../schema-names';

type Operation = Parameters<ResolverTs['response']['body']>[0];
type Content = { schema?: SchemaNode; keysToOmit?: string[] | null };

/** The key `@kubb/plugin-ts` claims an operation's names under, so each is claimed once. */
function operationKey(node: Operation, ...scope: string[]) {
  return ['operation', ...(node.pointer ? [node.pointer] : [node.method, node.path]), ...scope];
}

/**
 * The component a body or a response is: when its schema is only a `$ref` to it, and the
 * operation omits none of its properties.
 */
function componentOf(contents: Content[]): string | undefined {
  const [content] = contents;
  const { schema, keysToOmit } = content ?? {};
  return (schema?.type === 'ref' && !keysToOmit?.length && ast.ref.getName(schema)) || undefined;
}

/**
 * Whether a body or a response is a type of its own beside the component it is made from: it
 * omits read-only or write-only properties of one.
 */
function ownType(contents: Content[]): boolean {
  return contents.some((content) => content.keysToOmit?.length);
}

/** The names plugin-ts's resolver gave the types of each operation, by its `operationId`. */
export type OperationTypeNames = {
  /** Its request: `<Operation>Options`. */
  options: (operationId: string) => string;
};

/**
 * How `@kubb/plugin-ts` names an operation's request body and its response, of the status its
 * endpoint answers, the only ones a client's document has. An endpoint's `input` and `output` are
 * the document's components `<Operation>Input` and `<Operation>Output`, and its body and response
 * are `$ref`s to them: their types are the components' own, with no alias beside them (the
 * operation's declaration has the component's name, which the component's own declaration,
 * written first, stands for). A body or a response that omits a component's read-only or
 * write-only properties is a type of its own, `<Operation>RequestBody` or
 * `<Operation>ResponseBody`, and a response with no body `<Operation>Output`. Every name is claimed
 * through the resolver, so a name another type already has takes a number after it.
 */
export const operationTypeNames: ResolverPatch<ResolverTs> = {
  response: {
    body(node) {
      const contents = (node.requestBody?.content ?? []) as Content[];
      const component = componentOf(contents);
      if (component) {
        return this.name(component);
      }
      return this.resolveName({
        key: operationKey(node, 'response', 'body'),
        name: this.name(
          `${node.operationId} ${ownType(contents) ? 'Request Body' : SCHEMA_SUFFIXES.input}`,
        ),
      });
    },
    status(node, statusCode) {
      const response = node.responses.find((r) => String(r.statusCode) === String(statusCode));
      const contents = (response?.content ?? []) as Content[];
      const component = componentOf(contents);
      if (component) {
        return this.name(component);
      }
      return this.resolveName({
        key: operationKey(node, 'response', 'status', String(statusCode)),
        name: this.name(
          `${node.operationId} ${ownType(contents) ? 'Response Body' : SCHEMA_SUFFIXES.output}`,
        ),
      });
    },
  },
};

// Node types `@kubb/plugin-ts` prints as their primitive alone when nothing constrains them.
const plainTypes: Record<string, string> = {
  string: 'string',
  datetime: 'string',
  date: 'string',
  time: 'string',
  number: 'number',
  integer: 'integer',
  boolean: 'boolean',
};
const constraintKeys = [
  'min',
  'max',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'pattern',
];

/** The primitive a union member prints as, when it prints as that primitive alone. */
function plainPrimitive(member: SchemaNode): string | undefined {
  const node = member as Record<string, unknown>;
  const primitive = plainTypes[member.type];
  return primitive && !node.nullable && constraintKeys.every((key) => node[key] === undefined)
    ? primitive
    : undefined;
}

/**
 * How `@kubb/plugin-ts` prints the types, made to read as a person would write the same types:
 *
 * - `null` alone, which it prints as `null | null` (as the `null` of a nullable schema's `oneOf`).
 * - A union with several members that each print as one primitive and nothing else, which it
 *   prints as `string | string` (an input date: a date-time or a date string), with that
 *   primitive once.
 * - A success response with no body, a `HEAD` operation's or a `204` or `205`, as `void`.
 *
 * Each prints the same type it did: no property, parameter, response or optionality changes.
 */
export function printedTypes(): Macro {
  return {
    name: 'nestjs-endpoints-printed-types',
    schema(node) {
      if (node.type === 'null' && node.nullable) {
        return { ...node, nullable: undefined };
      }
      const union = ast.schema.narrow(node, 'union');
      if (!union?.members?.length) {
        return undefined;
      }
      const seen = new Set<string>();
      const members = union.members.filter((member) => {
        const primitive = plainPrimitive(member);
        if (primitive === undefined) {
          return true;
        }
        const first = !seen.has(primitive);
        seen.add(primitive);
        return first;
      });
      if (members.length === union.members.length) {
        return undefined;
      }
      if (members.length === 1) {
        const [member] = members;
        const primitive = plainPrimitive(member)!;
        return ast.factory.createSchema({
          ...union,
          type: primitive,
          primitive,
          members: undefined,
          strategy: undefined,
          discriminatorPropertyName: undefined,
        } as never);
      }
      return { ...union, members };
    },
    // A client's document has each operation's success response alone, the one its endpoint
    // answers.
    operation(node: OperationNode) {
      const bodiless = (statusCode: unknown) =>
        node.method === 'HEAD' || String(statusCode) === '204' || String(statusCode) === '205';
      if (!node.responses.some((response) => bodiless(response.statusCode))) {
        return undefined;
      }
      return {
        ...node,
        responses: node.responses.map((response) =>
          bodiless(response.statusCode)
            ? {
                ...response,
                content: response.content?.map((content) =>
                  content.contentType
                    ? content
                    : { ...content, schema: ast.factory.createSchema({ type: 'void' }) },
                ),
              }
            : response,
        ),
      };
    },
  };
}

/**
 * Prints each component of `document` that is only a `$ref` to another, as an endpoint's own
 * `input` that is a schema with an id of its own is, as an alias of that one:
 * `AccountSaveInput = Account`. `@kubb/adapter-oas` copies the target into it, which prints the
 * same type with a copy of each enum inside it, named after the alias.
 */
export function componentAliases(document: {
  components?: { schemas?: Record<string, Record<string, unknown>> };
}): Macro {
  const aliases = new Map<string, string>();
  for (const [name, schema] of Object.entries(document.components?.schemas ?? {})) {
    const { $ref: ref, ...rest } = schema;
    if (typeof ref === 'string' && refName(ref) !== undefined && !Object.keys(rest).length) {
      aliases.set(refTo(name), ref);
    }
  }
  return {
    name: 'nestjs-endpoints-component-aliases',
    schema(node) {
      const ref = node.pointer !== undefined ? aliases.get(node.pointer) : undefined;
      return ref && node.name
        ? ast.factory.createSchema({ type: 'ref', name: node.name, ref, pointer: node.pointer })
        : undefined;
    },
  };
}
