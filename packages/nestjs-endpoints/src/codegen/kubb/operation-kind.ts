/**
 * Which react-query helpers Kubb generates for each operation: a query hook
 * with `xQueryKey` / `xQueryOptions` for an `router.query()`, a mutation
 * hook with `xMutationKey` / `xMutationOptions` for an `router.mutation()`,
 * or nothing. The react-query plugin picks a kind by HTTP method, and every
 * endpoint is a POST unless it says otherwise, so the client hands the
 * plugin one `override` per operation that claims its method for its kind.
 * `reactQueryKinds` resolves the user's options once, as the plugin does:
 * `exclude`, then `include`, then the first matching `override`, whose
 * `query: false` or `mutation: false` still turns a kind off. It gives the
 * plugin those overrides, and the wrapper the kind of each operation it gets
 * helpers of, so the wrapper only refers to helpers that exist.
 */
import type { KeyTransformer } from '@kubb/plugin-react-query';
import type { EndpointDescriptor } from '../../descriptors';
import type { EndpointKind } from '../../endpoint-fn';
import type { JsonSchema } from '../../zod-to-openapi';
import { type OpenApiDocument, operationOf } from '../document';
import { queryKeyWithHeaders } from './query-key';

type KindOption = false | Record<string, unknown> | undefined;

type Filter =
  | { type: string; pattern: string | RegExp }
  | { type: 'extension'; key: string; value?: unknown };

type Override = Filter & {
  options: { query?: KindOption; mutation?: KindOption } & Record<string, unknown>;
};

/** The react-query plugin options that decide an operation's kind. */
export type OperationKindOptions =
  | {
      query?: KindOption;
      mutation?: KindOption;
      include?: readonly Filter[];
      exclude?: readonly Filter[];
      override?: readonly Override[];
    }
  | undefined;

/**
 * The operations the plugin generates helpers for, each with the options
 * each kind resolves to, the user's first matching `override`, and `kind`,
 * the kind it gets helpers of: its builder's (`descriptor.kind`), unless
 * that kind's options are `false`.
 */
function resolveKinds(
  descriptors: readonly EndpointDescriptor[],
  options: OperationKindOptions,
  document: OpenApiDocument,
) {
  const { include, exclude = [], override = [] } = options ?? {};
  return descriptors.flatMap((descriptor) => {
    const operation = operationOf(document, descriptor);
    const matches = (filter: Filter) => matchesOperation(descriptor, operation, filter);
    if (exclude.some(matches)) {
      return [];
    }
    if (include && !include.some(matches)) {
      return [];
    }
    const overridden = override.find(matches)?.options ?? {};
    const pick = (kind: EndpointKind) => (kind in overridden ? overridden[kind] : options?.[kind]);
    const resolved = { query: pick('query'), mutation: pick('mutation') };
    return [
      {
        descriptor,
        overridden,
        ...resolved,
        kind: resolved[descriptor.kind] === false ? undefined : descriptor.kind,
      },
    ];
  });
}

/**
 * The kind of each operation Kubb generates React Query helpers for, by `operationId`, and the
 * `override` list the plugin is given for it: per operation, the user's first matching override
 * with `query` and `mutation` replaced so the operation's method is claimed only by the kind it
 * gets helpers of; then the user's own overrides, which only an operation whose `operationId` a
 * `macros` entry changed reaches. An override's options replace the plugin's own, key by key, so
 * each kind carries the `importPath` the plugin would otherwise default to.
 */
export function reactQueryKinds(
  descriptors: readonly EndpointDescriptor[],
  options: OperationKindOptions,
  document: OpenApiDocument,
): { helperKinds: Map<string, EndpointKind>; overrides: Override[] } {
  const resolved = resolveKinds(descriptors, options, document);
  const helperKinds = new Map<string, EndpointKind>();
  for (const { descriptor, kind } of resolved) {
    if (kind) {
      helperKinds.set(descriptor.operationId, kind);
    }
  }
  return { helperKinds, overrides: [...resolved.map(overrideOf), ...(options?.override ?? [])] };
}

/** The override that claims the method of `resolved`'s operation for the kind it gets helpers of. */
function overrideOf(resolved: ReturnType<typeof resolveKinds>[number]): Override {
  const { descriptor, overridden, kind } = resolved;
  // The operation's kind claims its method, and the other kind none.
  const claim = (claimant: EndpointKind) => ({
    importPath: '@tanstack/react-query',
    ...resolved[claimant],
    methods: claimant === kind ? [descriptor.method.toUpperCase()] : [],
  });
  return {
    type: 'operationId',
    // The operation's id alone: `@kubb/core` reads a string pattern as a regular expression.
    pattern: new RegExp(`^${RegExp.escape(descriptor.operationId)}$`),
    options: {
      ...overridden,
      // A key of the user's own for the operation still ends with the request's headers.
      ...(overridden.queryKey !== undefined && {
        queryKey: queryKeyWithHeaders(overridden.queryKey as KeyTransformer),
      }),
      query: claim('query'),
      mutation: claim('mutation'),
    },
  };
}

/**
 * `@kubb/core`'s `matchesOperation`, over the operation of the client's document for the
 * descriptor, as `@kubb/adapter-oas` reads it into Kubb's operation: a string pattern is a
 * regular expression; a method is matched whatever its case, against the upper-case method;
 * the tags and the request's content types are the operation's, and its extensions its `x-`
 * keys.
 */
function matchesOperation(
  descriptor: EndpointDescriptor,
  operation: JsonSchema,
  filter: Filter,
): boolean {
  if (filter.type === 'extension' && 'key' in filter) {
    return (
      filter.key.startsWith('x-') &&
      Object.hasOwn(operation, filter.key) &&
      (filter.value === undefined || operation[filter.key] === filter.value)
    );
  }
  if (!('pattern' in filter)) {
    return false;
  }
  const { pattern } = filter;
  const test = (value: string) =>
    typeof pattern === 'string' ? new RegExp(pattern).test(value) : value.match(pattern) !== null;
  const body = operation.requestBody as { content?: Record<string, unknown> } | undefined;
  switch (filter.type) {
    case 'tag':
      return ((operation.tags ?? []) as string[]).some(test);
    case 'operationId':
      return test(descriptor.operationId);
    case 'path':
      return test(descriptor.url);
    case 'method': {
      const method = descriptor.method.toUpperCase();
      return typeof pattern === 'string'
        ? new RegExp(pattern, 'i').test(method)
        : method.match(
            pattern.ignoreCase ? pattern : new RegExp(pattern.source, `${pattern.flags}i`),
          ) !== null;
    }
    case 'contentType':
      return Object.keys(body?.content ?? {}).some(test);
    default:
      return false;
  }
}
