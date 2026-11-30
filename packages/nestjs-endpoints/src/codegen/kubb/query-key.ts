import { type KeyTransformer, queryKeyTransformer } from '@kubb/plugin-react-query';

// The last entry of a key, as generated code: `{ headers }` when the request has a header value.
const headersEntry =
  '...(headers && Object.values(headers).some((value) => value !== undefined) ? [{ headers }] : [])';

/**
 * The `queryKey` builder of a React Query client: `transformer`'s key, Kubb's own unless the user
 * gives one, then, for an operation with header parameters, `{ headers }` when the request has a
 * header value. Each value of a header is a cache entry of its own, and a filter by the
 * operation's URL, or by its URL and query, still matches it.
 */
export function queryKeyWithHeaders(transformer: KeyTransformer = queryKeyTransformer) {
  return ((props) => [
    ...transformer(props),
    ...(props.node.parameters.some((parameter) => parameter.in === 'header') ? [headersEntry] : []),
  ]) satisfies KeyTransformer;
}
