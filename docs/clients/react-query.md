---
description: The generated React Query client — hooks on the client object, queryOptions and mutationOptions outside React, query keys and request schemas.
---

# React Query client

The React Query client is the [fetch client](./fetch.md) with a typed
[TanStack Query](https://tanstack.com/query) hook beside every operation. An endpoint built
with `router.query()` gets a query hook, and one built with `router.mutation()` a mutation hook.

[Declare it](./codegen.md#set-it-up) in `NestjsEndpoints.forRoot`, with `type: 'react-query'`.

## Requirements

- **TanStack Query 5.102 or later**, and React, in the app that uses the client.
- **A runtime with `fetch`**: every browser, and Node.js 18 or later.

::: code-group

```bash [npm]
npm install @tanstack/react-query
```

```bash [pnpm]
pnpm add @tanstack/react-query
```

:::

## Provide the client

Create a client, and put it in context beside your [`QueryClient`](https://tanstack.com/query/latest/docs/framework/react/reference/classes/QueryClient):

```tsx twoslash
import type { ReactNode } from 'react';
// ---cut---
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiClientProvider, createApiClient } from './generated/react-query-client.js';

const queryClient = new QueryClient();
export const api = createApiClient({
  baseURL: 'https://api.example.com',
});

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={api}>
        {children}
      </ApiClientProvider>
    </QueryClientProvider>
  );
}
```

`createApiClient` takes the [fetch client's config](./fetch.md#create-a-client).

## Hooks

`useApiClient()` returns the client. Hooks and request functions sit side by side on it, under
the [namespaces](./namespaces.md) your routers declare:

```tsx twoslash
import { useApiClient } from './generated/react-query-client.js';
// ---cut---
export function Orders() {
  const client = useApiClient();

  // router.query()  →  a query hook
  const orders = client.orders.useList({
    query: { page: 1 },
    body: {},
  });
  // router.mutation()  →  a mutation hook
  const cancel = client.orders.useCancel();

  return (
    <ul>
      {orders.data?.map((order) => (
        <li key={order.id}>
          #{order.id} is {order.status}
          <button
            onClick={() =>
              cancel.mutate({ path: { orderId: order.id } })
            }
          >
            Cancel
          </button>
        </li>
      ))}
    </ul>
  );
}
```

A hook takes TanStack Query's options under `query` or `mutation`, and
[per-call options](./calls.md#per-call-options) under `client`. A client
[`retry`](./calls.md#retries) compounds with TanStack Query's own: in hooks, use TanStack Query's.

## Outside React

Each request function also has `queryOptions()`, `queryKey()`, `mutationOptions()` and
`mutationKey()`, bound to its client, for TanStack Query outside a hook:

```tsx twoslash
import type { QueryClient } from '@tanstack/react-query';
import { createApiClient } from './generated/react-query-client.js';
const api = createApiClient();
// ---cut---
// A route loader: no React, no hooks.
export const loader = (
  queryClient: QueryClient,
  orderId: number,
) =>
  queryClient.query(
    api.orders.view.queryOptions({ path: { orderId } }),
  );
```

### Query keys

A query's key starts with `{ url }`, the endpoint's route, so the URL alone matches every cached
call of an operation:

```ts
// every cached call of /orders/list
queryClient.invalidateQueries({
  queryKey: [{ url: '/orders/list' }],
});
```

## Request schemas

Each request function carries its request as JSON Schema in `schemas.path`, `schemas.query`,
`schemas.headers` and `schemas.input`, for the parts its endpoint declares:

```tsx twoslash
import { useApiClient } from './generated/react-query-client.js';
const client = useApiClient();
// ---cut---
const schema = client.orders.create.schemas.input;
//    ^?
```

Each is self-contained JSON Schema, every `$ref` resolved, typed `RequestSchema<T>` by the value
it describes. [Forms with TanStack Form](../recipes/tanstack-form.md) builds a typed form from one.

## Plugin options

A client's [`options`](./codegen.md#set-it-up) are passed to
[`@kubb/plugin-react-query`](https://kubb.dev/extensions/kubb-labs/plugin-react-query/options).
nestjs-endpoints ignores [`query.methods`](https://kubb.dev/extensions/kubb-labs/plugin-react-query/options#querymethods) and [`mutation.methods`](https://kubb.dev/extensions/kubb-labs/plugin-react-query/options#mutationmethods), since the endpoint's builder
decides an operation's kind, and sets [`client`](https://kubb.dev/extensions/kubb-labs/plugin-react-query/options#client), [`hooks`](https://kubb.dev/extensions/kubb-labs/plugin-react-query/options#hooks), `output` and `group` itself.
