/**
 * Shared logic for turning the endpoints' descriptors into the nested,
 * namespaced client shape — operation collection (by `namespaceChain`, under
 * the names the generated code gives them), bucket-tree assembly with
 * collision detection, and serialization to an object literal. Consumed by
 * the client and react-query wrapper builders in `./kubb`, which supply the
 * per-operation access expressions.
 */

import { casing } from '@kubb/kit';
import { resolverReactQuery } from '@kubb/plugin-react-query';
import type { EndpointDescriptor } from '../../descriptors';
import type { EndpointKind } from '../../endpoint-fn';
import type { JsonSchema } from '../../zod-to-openapi';
import { type OpenApiDocument, operationOf } from '../document';

/**
 * The operation's request function on the generated flat module
 * (`authLogin`), named as Kubb names it: `@kubb/plugin-client` and
 * `@kubb/plugin-react-query` share this rule.
 */
export function operationSourceName(operationId: string): string {
  return resolverReactQuery.name(operationId);
}

/** The operation's React Query hook, as Kubb names it (`useAuthLogin`). */
export function hookName(operationId: string): string {
  const name = operationSourceName(operationId);
  return 'use' + name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * Strip the namespace chain's PascalCase prefix from a generated flat
 * function / hook name. The transform is lenient: if the flat name
 * does not begin with the expected tokens, the original name is returned
 * unchanged.
 *
 * Rules:
 * - If the name starts with `use` (React Query hook), the prefix is
 *   preserved and the strip happens on the remainder.
 * - The namespace chain is concatenated as a single PascalCase prefix
 *   (e.g., `['shop', 'catalog', 'featured']` → `ShopCatalogFeatured`), each
 *   segment cased as Kubb cases the names it generates, and that prefix is
 *   stripped if present. Partial matches are not stripped — the full prefix
 *   must match.
 * - After stripping, the remainder's first letter is lower-cased (so
 *   `ProductList` → `productList`), except when a `use`
 *   prefix is re-attached, in which case the remainder stays
 *   PascalCase (so `use` + `WeekUpdate` → `useWeekUpdate`).
 * - If stripping would leave an empty remainder, the original flat
 *   name is returned unchanged (same lenient fallback as a non-match).
 */
export function stripNamespaceFromFlatName(flatName: string, namespaceChain: string[]): string {
  if (namespaceChain.length === 0) {
    return flatName;
  }

  const hasUsePrefix = /^use[A-Z]/.test(flatName);
  const rawBody = hasUsePrefix ? flatName.slice(3) : flatName;
  // The generated client emits plain fns as camelCase (`userCreate`) and hooks
  // as `use` + PascalCase (`useUserCreate`). Normalize to PascalCase so a
  // single prefix-match handles both forms.
  const body = rawBody.charAt(0).toUpperCase() + rawBody.slice(1);

  const prefix = namespaceChain.map((segment) => casing.pascal(segment)).join('');
  if (!body.startsWith(prefix)) {
    // Lenient: leave the name alone when it doesn't begin with the chain.
    return flatName;
  }

  const tail = body.slice(prefix.length);
  // Next char after the stripped prefix must be an uppercase letter
  // (PascalCase word boundary). If it isn't, the match was only partial
  // within a token (e.g. chain `['user']` vs body `UserneamesList`),
  // so leave the name alone. A full match would erase the name entirely —
  // leave it alone too.
  if (!/^[A-Z0-9]/.test(tail)) {
    return flatName;
  }

  if (hasUsePrefix) {
    return 'use' + tail;
  }
  return tail.charAt(0).toLowerCase() + tail.slice(1);
}

/**
 * Each operation is emitted in one of two forms inside its namespace bucket on
 * the wrapper's client object:
 *
 * - `plain` — camelCase request function (e.g. `signOut`) bound to the
 *   instance's Kubb client via `bindClient`.
 * - `hook`  — `use` + PascalCase React Query hook (e.g. `useSignOut`) wrapped
 *   via `bindHook`, which reads its client from React context.
 *
 * The axios and fetch wrappers emit only the `plain` form. A plain and a hook
 * variant always land on different bucket keys (hook keys start with `use`), so
 * a single key never holds both.
 */
type Shape = 'plain' | 'hook';

/**
 * What the wrapper needs to know about an operation's generated function to
 * bind it: its kind, whose client its calls go through, and whether the
 * operation carries request data (path or query parameters, or a body), which
 * decides whether a query hook takes a leading request argument.
 */
export type OperationTarget = {
  operationId: string;
  kind: EndpointKind;
  hasRequest: boolean;
  /**
   * The lines of the operation's doc comment, as Kubb writes it on its request function and its
   * hook: its route, its description and its summary.
   */
  comment: string[];
};

type NamespacedOp = OperationTarget & {
  namespaceChain: string[];
  /** Identifier on the generated `clients` / `hooks` module. */
  sourceName: string;
  /** Property name on the nested api object after namespace stripping. */
  propertyName: string;
};

/** One entry in a bucket: the emitted source name and which form it is. */
type BucketEntry = OperationTarget & {
  sourceName: string;
  variant: Shape;
};

/** `undefined` leaves the operation's key out of that form. */
type Access = (sourceName: string, target: OperationTarget) => string | undefined;

type BucketNode = {
  /** keyed by propertyName; exactly one op per key */
  methods: Map<string, BucketEntry>;
  buckets: Map<string, BucketNode>;
};

function emptyBucket(): BucketNode {
  return { methods: new Map(), buckets: new Map() };
}

/** Where a parameter of the operation is one of its request's: its path, query, headers or cookies. */
const requestLocations = new Set(['path', 'query', 'header', 'cookie']);

/**
 * Whether Kubb gives the operation's generated functions a request argument, as its React Query
 * plugin decides it from the operation of the client's document: any parameter of its path,
 * query, headers or cookies, or a body with a schema.
 */
function hasRequestData(operation: JsonSchema): boolean {
  const parameters = (operation.parameters ?? []) as { in?: string }[];
  const content = (operation.requestBody as { content?: Record<string, JsonSchema> } | undefined)
    ?.content;
  return (
    parameters.some((p) => requestLocations.has(String(p.in))) ||
    Object.values(content ?? {}).some((media) => media.schema !== undefined)
  );
}

/** The lines of the doc comment of `operation`, the operation of `descriptor`. */
function commentOf(descriptor: EndpointDescriptor, operation: JsonSchema): string[] {
  // Each line as Kubb writes it on the request function, `*/` as `* /` so it ends no comment,
  // and a line after the first that starts with `@` escaped, to read as text and not as a tag.
  const lines = (tag: string, text: unknown) =>
    typeof text === 'string' && text
      ? `${tag} ${text}`
          .split(/\r?\n/)
          .map((line) => line.trim().replace(/\*\//g, '* /'))
          .filter(Boolean)
          .map((line, i) => (i > 0 ? line.replace(/^@/, '\\@') : line))
      : [];
  return [
    `\`${descriptor.method.toUpperCase()} ${descriptor.url}\``,
    ...lines('@description', operation.description),
    ...lines('@summary', operation.summary),
  ];
}

function collectOperations(
  descriptors: readonly EndpointDescriptor[],
  document: OpenApiDocument,
  shape: Shape,
): NamespacedOp[] {
  return descriptors.map((d) => {
    const sourceName =
      shape === 'hook' ? hookName(d.operationId) : operationSourceName(d.operationId);
    const operation = operationOf(document, d);
    return {
      namespaceChain: d.namespaceChain,
      sourceName,
      propertyName: stripNamespaceFromFlatName(sourceName, d.namespaceChain),
      operationId: d.operationId,
      kind: d.kind,
      hasRequest: hasRequestData(operation),
      comment: commentOf(d, operation),
    };
  });
}

function placeOp(
  root: BucketNode,
  op: NamespacedOp,
  variant: Shape,
  reservedRootNames: ReadonlySet<string>,
) {
  let bucket = root;
  const isRoot = op.namespaceChain.length === 0;
  for (const segment of op.namespaceChain) {
    if (bucket === root && reservedRootNames.has(segment)) {
      throw new Error(
        `Router namespace segment "${segment}" collides with a reserved ` +
          `client-object key. Rename the router namespace.`,
      );
    }
    let next = bucket.buckets.get(segment);
    if (!next) {
      if (bucket.methods.has(segment)) {
        throw new Error(
          `Namespace bucket "${segment}" collides with an operation of ` +
            `the same name at the same level. Rename the operation, the ` +
            `router namespace, or the exporting endpoint's URL.`,
        );
      }
      next = emptyBucket();
      bucket.buckets.set(segment, next);
    }
    bucket = next;
  }
  const { propertyName, sourceName, operationId, kind, hasRequest, comment } = op;
  if (isRoot && reservedRootNames.has(propertyName)) {
    throw new Error(
      `Operation "${sourceName}" collides with a reserved client-object ` +
        `key "${propertyName}". Rename the endpoint or give the router ` +
        `an explicit namespace so the operation moves into a bucket.`,
    );
  }
  if (bucket.buckets.has(propertyName)) {
    throw new Error(
      `Operation "${sourceName}" (mapped to "${propertyName}") collides ` +
        `with a nested namespace bucket of the same name at the same ` +
        `level. Rename the operation or the conflicting router namespace.`,
    );
  }
  const existing = bucket.methods.get(propertyName);
  if (existing) {
    throw new Error(
      `Two operations resolve to the same wrapper property "${propertyName}" ` +
        `at the same level ("${existing.sourceName}" and "${sourceName}"). ` +
        `Rename one of the endpoints or adjust their namespaces.`,
    );
  }
  bucket.methods.set(propertyName, {
    sourceName,
    variant,
    operationId,
    kind,
    hasRequest,
    comment,
  });
}

function buildBucketRoot(
  plainOps: NamespacedOp[],
  hookOps: NamespacedOp[],
  reserved: ReadonlySet<string>,
): BucketNode {
  const root = emptyBucket();
  for (const op of plainOps) {
    placeOp(root, op, 'plain', reserved);
  }
  for (const op of hookOps) {
    placeOp(root, op, 'hook', reserved);
  }
  return root;
}

/**
 * Quote bucket / method keys that aren't safe JS identifiers so the
 * emitted wrapper still parses. Most router-derived namespaces are
 * camelCase tokens that are safe bare; kebab-case segments get quoted.
 */
function safeKey(name: string): string {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
    return name;
  }
  return JSON.stringify(name);
}

function serializeBucket(
  bucket: BucketNode,
  indent: string,
  plainAccess: Access,
  hookAccess: Access | null,
  chain: string[],
  tagDescriptions: ReadonlyMap<string, string>,
  rootExtras: string[] = [],
): string {
  const lines: string[] = ['{'];
  const inner = indent + '  ';
  for (const extra of rootExtras) {
    lines.push(`${inner}${extra},`);
  }
  for (const [name, entry] of bucket.methods) {
    const access = entry.variant === 'hook' ? hookAccess : plainAccess;
    const expression = access?.(entry.sourceName, entry);
    if (expression !== undefined) {
      // The method's own, which its hover shows: the value's type carries no comment of its own.
      lines.push(
        `${inner}/**`,
        ...entry.comment.map((line) => `${inner} * ${line}`),
        `${inner} */`,
      );
      lines.push(`${inner}${safeKey(name)}: ${expression},`);
    }
  }
  for (const [name, child] of bucket.buckets) {
    const childChain = [...chain, name];
    const desc = tagDescriptions.get(childChain.join('/'));
    if (desc) {
      const safe = desc.replace(/\*\//g, '*\\/');
      if (safe.includes('\n')) {
        lines.push(`${inner}/**`);
        for (const raw of safe.split('\n')) {
          lines.push(`${inner} *${raw ? ` ${raw}` : ''}`);
        }
        lines.push(`${inner} */`);
      } else {
        lines.push(`${inner}/** ${safe} */`);
      }
    }
    lines.push(
      `${inner}${safeKey(name)}: ${serializeBucket(
        child,
        inner,
        plainAccess,
        hookAccess,
        childChain,
        tagDescriptions,
      )},`,
    );
  }
  lines.push(`${indent}}`);
  return lines.join('\n');
}

/**
 * Reserved at the root of the namespaced client object, on every client alike: Kubb's
 * `interceptors`, and the axios client's `axios`.
 */
const ROOT_RESERVED: ReadonlySet<string> = new Set(['axios', 'interceptors']);

/**
 * Serialize the descriptors into the nested, namespaced client object
 * literal — the single orchestration shared by the client and react-query
 * wrapper builders. `plainAccess` maps an operation's flat source name
 * to the expression placed in the object; `hookAccess` does the same for the
 * paired React Query hook (pass `null` for an axios or fetch client). Both also get
 * the operation's {@link OperationTarget}. `tagDescriptions` maps a namespace
 * chain joined with `/` to the description written above its bucket.
 * `rootExtras` are extra root-level entries (`interceptors`, and the axios client's `axios`).
 */
export function buildClientObjectExpression(params: {
  descriptors: readonly EndpointDescriptor[];
  /** The client's own document, which has each descriptor's operation. */
  document: OpenApiDocument;
  tagDescriptions: ReadonlyMap<string, string>;
  plainAccess: Access;
  hookAccess: Access | null;
  rootExtras: string[];
  indent?: string;
}): string {
  const {
    descriptors,
    document,
    tagDescriptions,
    plainAccess,
    hookAccess,
    rootExtras,
    indent = '    ',
  } = params;
  const plainOps = collectOperations(descriptors, document, 'plain');
  const hookOps = hookAccess ? collectOperations(descriptors, document, 'hook') : [];
  const root = buildBucketRoot(plainOps, hookOps, ROOT_RESERVED);
  return serializeBucket(root, indent, plainAccess, hookAccess, [], tagDescriptions, rootExtras);
}
