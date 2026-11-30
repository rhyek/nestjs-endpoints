---
description: Generate a typed fetch, axios or React Query client from your endpoints' Zod schemas - declare the clients in NestjsEndpoints.forRoot, and write them as the app starts or with a command.
---

# Generating clients

nestjs-endpoints writes a typed client for your API, generated from each endpoint's Zod schemas:
a [fetch](./fetch.md) client, an [axios](./axios.md) client, a [React Query](./react-query.md)
client, or several of each. You declare them once, in `NestjsEndpoints.forRoot`. Every client
takes the same config and calls an operation the same way: see
[Calling the API](./calls.md).

```ts twoslash
// @noErrors
import { createApiClient } from './generated/fetch-client.js';
// ---cut---
const client = createApiClient({
  baseURL: 'https://api.example.com',
});

const { data: order } = await client.orders.
//                                          ^|




```

## Requirements

- **A runtime with `fetch`**, for the fetch and React Query clients: every browser, and Node 18
  or later.
- **`axios` 1.20 or later**, for the axios client.
- **`@tanstack/react-query` 5.102 or later** and `react`, for the React Query client.
- **The `dom` lib.** The generated code type-checks with it, so a Node-only project that
  compiles a client adds it to its tsconfig: [`"lib": ["esnext", "dom"]`](https://www.typescriptlang.org/tsconfig/#lib).

## Set it up

List the clients in `clients`, beside the app's root router:

```ts
// src/app.module.ts
import path from 'node:path';
import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './endpoints/router.js';

@Module({
  imports: [
    NestjsEndpoints.forRoot({
      router,
      clients: () => {
        const dir = import.meta.dirname;
        return [
          {
            type: 'fetch',
            outputFile: path.join(
              dir,
              '../generated/fetch-client.ts',
            ),
          },
          {
            type: 'react-query',
            outputFile: path.join(
              dir,
              '../../web/src/api-client.tsx',
            ),
          },
        ];
      },
    }),
  ],
})
export class AppModule {}
```

`clients` is a list, or a function that returns one. Each entry writes one client:

| Option | |
| --- | --- |
| `type` | `'fetch'`, `'axios'` or `'react-query'`. |
| `outputFile` | Where to write the client: a `.ts` or `.tsx` file. |
| `namespaces` | Limit the client to these top-level [namespaces](./namespaces.md#a-client-per-front-end). Leave it out for every operation. |
| `options` | React Query only: options for [`@kubb/plugin-react-query`](https://kubb.dev/extensions/kubb-labs/plugin-react-query/options), such as query keys. |

## When they are written

**As the app starts, in development.** The app writes its clients once it listens, so a page the
new client reloads finds the API up. An app that never calls `listen()` writes none. A client
that fails to be written is logged, the client on disk stays as it was, and the app keeps running. A client is rewritten only when what it is generated from
changed, such as an endpoint's schema or the client's own options, so under a dev server that
[restarts on change](../guide/development.md), saving an endpoint file updates the client.

`generateClientsOnStart` decides where. By default it is on when `NODE_ENV` is `development` or
not set, as under [`nest start --watch`](https://docs.nestjs.com/cli/usages#nest-start), and off for any other value, as under a test runner or
in production.

**With a command.** [`nestjs-endpoints generate`](#the-command) writes them without starting the
app.

## What is written

```
generated/
├── fetch-client.ts     ← the file you import
└── fetch-client/       ← generated code behind it
```

Each client is its `outputFile` and a folder of the same name beside it. **Import only from the
file.** Commit both, or ignore both. Generating a client again rewrites only the files
that changed.

The file exports these, but for a type of its own whose name one of the app's types has:

| Export | fetch | axios | React Query |
| --- | --- | --- | --- |
| `createApiClient(config?)` | ✓ | ✓ | ✓ |
| `ApiClientConfig`, what `createApiClient` takes | ✓ | ✓ | ✓ |
| `ApiClient`, the client's type | ✓ | ✓ | ✓ |
| `useApiClient()`, `ApiClientProvider` | | | ✓ |
| `ResponseError`, `isResponseError()` | ✓ | ✓ | ✓ |
| `ConnectionError`, `isConnectionError()` | ✓ | ✓ | ✓ |
| `RequestSchema`, the type of an operation's [request schemas](./react-query.md#request-schemas) | | | ✓ |
| `QueryOperationOptions`, what a query's request function takes, `MutationOperationOptions`, a mutation's, without [`retry`](./calls.md#retries), and `QueryRetry`, a query's `retry` | ✓ | ✓ | ✓ |
| Each operation's types: its path parameters `OrdersViewPath`, its search parameters `OrdersListQuery`, its header parameters `OrdersListHeaders`, the body it sends `OrdersCreateInput` and what it gets back `OrdersCreateOutput`, … | ✓ | ✓ | ✓ |

`OrdersCreateInput` and `OrdersCreateOutput` are the endpoint's `input` and `output` schemas.
A body leaves out the properties of `input` marked
[`.meta({ readOnly: true })`](https://zod.dev/metadata#meta), and is typed
`OrdersCreateRequestBody`; a response leaves out those of `output` marked
`.meta({ writeOnly: true })`, and is typed `OrdersCreateResponseBody`. An `input` or an `output`
that is a schema with an id of its own is typed whole.

A name a shared schema already has takes a number after it, as `OrdersCreateRequestBody2`.

## The command

`nestjs-endpoints generate` writes every client the app declares without starting the app: no
provider is made, no lifecycle hook runs, and nothing listens. Use it as a build or CI step, or
when the dev server is not running.

Give it the file that exports the app's root module, as the app runs it:

::: code-group

```bash [Nest CLI]
nest build && nestjs-endpoints generate dist/app.module.js
```

```bash [A TypeScript loader]
nestjs-endpoints generate src/app.module.ts \
  --import @oxc-node/core/register
```

:::

- **The module** is the file's default export, or else its export named `AppModule`, or else the
  only module it exports.
- **`--import`** names a module for Node to import first, as Node's own [`--import`](https://nodejs.org/api/cli.html#--importmodule) does: the
  loader a TypeScript file needs.
