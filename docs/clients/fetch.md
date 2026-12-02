---
description: The generated fetch client - a typed function per endpoint that sends through fetch, in a browser, Node or anywhere else fetch runs, with nothing to install.
---

# fetch client

The fetch client is a plain object with one typed function per endpoint, which sends through
[`fetch`](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API). It runs anywhere fetch
does: a browser, Node, another service, or your tests.

[Declare it](./codegen.md#set-it-up) in `NestjsEndpoints.forRoot`, with `type: 'fetch'`.

## Requirements

- **A runtime with `fetch`**: every browser, and Node.js 18 or later. Nothing to install.

## Create a client

`createApiClient` takes the [config every client takes](./calls.md#create-a-client), and the
`fetch` to send through:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
declare function traced(request: Request, init?: RequestInit): Promise<Response>;
// ---cut---
const client = createApiClient({
  baseURL: 'https://api.example.com',
  headers: { 'x-tenant': 'acme' },
  fetch: (request, init) => traced(request, init),
});
```

- **`fetch`** is called with each [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request).
  Without it, a call uses `globalThis.fetch` as it is when the call is made, so a fetch that a
  framework or a test tool patches after the client is made is the one used.
- **`options`**, in the config and on a call, is a
  [`RequestInit`](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit): `cache`,
  `redirect`, `keepalive`, `mode`, and Next.js's
  [`next`](https://nextjs.org/docs/app/api-reference/functions/fetch#optionsnextrevalidate), which
  reaches the `fetch` the client sends through.

Calls, results, errors and interceptors are the same on every client: see
[Calling the API](./calls.md).

## In tests

A `fetch` of your own can answer in place of the server:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
// ---cut---
const client = createApiClient({
  baseURL: 'https://api.test',
  fetch: async () =>
    Response.json({ id: 1, status: 'pending', total: 20 }),
});
```

To test the app itself through its client, see [Testing](../guide/testing.md).
