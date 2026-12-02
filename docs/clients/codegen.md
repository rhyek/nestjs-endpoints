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

**As the app starts, in development.** Once it listens, the app rewrites each client whose
endpoints or options changed, so under a dev server that
[restarts on change](../guide/development.md), saving an endpoint updates its clients. A client
that fails to be written stays as it was on disk. `generateClientsOnStart` decides it, on by
default when `NODE_ENV` is `development` or not set, as under [`nest start --watch`](https://docs.nestjs.com/cli/usages#nest-start).

**With a command.** [`nestjs-endpoints generate`](#the-command) writes them without starting the
app.

## What is written

```
generated/
├── fetch-client.ts     ← the file you import
└── fetch-client/       ← generated code behind it
```

Each client is its `outputFile` and a folder of the same name beside it. **Import only from the
file.** Commit both, or ignore both.

The file exports:

| Export | fetch | axios | React Query |
| --- | --- | --- | --- |
| `createApiClient(config?)`, and the `ApiClientConfig` and `ApiClient` types | ✓ | ✓ | ✓ |
| `useApiClient()`, `ApiClientProvider` | | | ✓ |
| `ResponseError`, `ConnectionError`, `isResponseError()`, `isConnectionError()` | ✓ | ✓ | ✓ |
| `QueryOperationOptions`, `MutationOperationOptions`, `QueryRetry`: a call's [options](./calls.md#per-call-options) | ✓ | ✓ | ✓ |
| `RequestSchema`, the type of an operation's [request schemas](./react-query.md#request-schemas) | | | ✓ |
| Each operation's types, as `OrdersViewPath`, `OrdersListQuery`, `OrdersListHeaders`, `OrdersCreateInput` and `OrdersCreateOutput` | ✓ | ✓ | ✓ |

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
