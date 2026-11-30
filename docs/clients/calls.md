---
description: What every generated client shares - its config, calling an operation, reading results, handling errors, per-call options and interceptors.
---

# Calling the API

The [fetch](./fetch.md), [axios](./axios.md) and [React Query](./react-query.md) clients take the
same config and call an operation the same way. The samples use the fetch client.

## Create a client

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
// ---cut---
const client = createApiClient({
  baseURL: 'https://api.example.com',
  headers: { 'x-tenant': 'acme' },
  credentials: 'include',
});
```

- **`baseURL`**: where the API is. Without it, a browser calls the page's own origin.
- **`headers`**: sent with every call.
- **`credentials`**: as fetch's
  [`credentials`](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit#credentials).
- **`options`**: the [per-call options](#per-call-options) every call starts from.
- **`retry`**: see [Retries](#retries).

Each client also takes [`fetch`](./fetch.md#create-a-client) or
[`axios`](./axios.md#create-a-client), what it sends through. All of it is optional.

## Call an operation

An operation takes its endpoint's `path`, `query`, `headers` and `input` (as `body`) in one
object:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
const created = await client.orders.create({
  body: { productId: 'sku_42', quantity: 2 },
});

const page = await client.orders.list({
  query: { page: 2 },
  body: { status: 'pending' },
});

const order = await client.orders.view({ path: { orderId: 1 } });
```

Names come from the endpoint's URL and [namespace](./namespaces.md#how-names-are-derived). A
call resolves to the response, with `data` typed from the endpoint's `output`:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
const result = await client.orders.view({ path: { orderId: 1 } });

result;
// ^?
```

`.unwrap()` resolves to the body alone:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
const order = await client.orders
  .view({ path: { orderId: 1 } })
  .unwrap();
```

## Errors

A status outside 2xx throws a `ResponseError`, with `status` and the body in `data`:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
import { isResponseError } from './generated/fetch-client.js';

try {
  await client.orders.view({ path: { orderId: 404 } });
} catch (error) {
  if (isResponseError(error) && error.status === 404) {
    // error.data is the response body
    console.log(error.data);
  } else {
    throw error;
  }
}
```

With `throwOnError: false`, a call resolves on any status, with the error body in `error`:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
const result = await client.orders.view({
  path: { orderId: 404 },
  throwOnError: false,
});

if (result.error) {
  console.log(result.status, result.error);
}
```

A request that gets no response throws a `ConnectionError`, which `isConnectionError()`
recognizes, with fetch's or axios's error as its `cause`.

## Per-call options

- **`options`**: [`RequestInit`](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit),
  or [axios request config](https://axios.rest/pages/advanced/request-config) for the axios client.
- **`signal`**: an [`AbortSignal`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal).
- **`throwOnError`**: see [Errors](#errors).

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
const controller = new AbortController();

await client.orders.view({
  path: { orderId: 1 },
  options: { cache: 'no-store' },
  signal: controller.signal,
});
```

## Retries

`retry` sends a failed query again: a count, or
[Kubb's retry options](https://kubb.dev/extensions/kubb-labs/plugin-fetch/guides/configure-requests#retry-a-failed-call).
A call's own wins over the client's:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
// ---cut---
const client = createApiClient({ retry: { limit: 2 } });

await client.orders.list({
  query: { page: 1 },
  body: { status: 'paid' },
  retry: false,
});
```

Mutations never retry, since a retried write can apply twice.

## Interceptors

`client.interceptors` runs your functions on every request, response and error:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
declare const session: { token(): Promise<string> };
declare function signIn(): void;
// ---cut---
import { isResponseError } from './generated/fetch-client.js';

client.interceptors.request.use(async (request) => {
  const token = await session.token();
  request.headers['authorization'] = `Bearer ${token}`;
  return request;
});

client.interceptors.error.use((error) => {
  if (isResponseError(error) && error.status === 401) {
    signIn();
  }
  return error;
});
```

Each returns what it got, or a replacement. `use()` returns an id for `eject(id)`.
