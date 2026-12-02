---
description: The generated axios client - a typed function per endpoint that sends through an axios instance of your own, configured with axios's defaults, interceptors and adapters.
---

# axios client

The axios client is a plain object with one typed function per endpoint, which sends through an
[axios](https://axios.rest) instance. It runs anywhere axios does: a browser, another Node service,
or your tests. Pick it over the [fetch client](./fetch.md) to configure axios itself: its
defaults, its interceptors, its adapter.

[Declare it](./codegen.md#set-it-up) in `NestjsEndpoints.forRoot`, with `type: 'axios'`.

## Requirements

- **axios 1.20 or later**, in the package that uses the client.
- **The `dom` lib.** The client type-checks against it, so a Node-only project adds it to its
  tsconfig: [`"lib": ["esnext", "dom"]`](https://www.typescriptlang.org/tsconfig/#lib). Kubb's
  axios runtime needs it ([kubb-labs/plugins#1658](https://github.com/kubb-labs/plugins/issues/1658)).

::: code-group

```bash [npm]
npm install axios
```

```bash [pnpm]
pnpm add axios
```

:::

## Create a client

`createApiClient` takes the [config every client takes](./calls.md#create-a-client), and the
axios instance to send through, under `axios`: [axios defaults](https://axios.rest/pages/advanced/config-defaults#custom-instance-defaults) for a new one, or an
[instance](https://axios.rest/pages/advanced/create-an-instance) you already built.

```ts twoslash
import axios from 'axios';
import { createApiClient } from './generated/axios-client.js';
// ---cut---
const client = createApiClient({
  baseURL: 'https://api.example.com',
  headers: { 'x-tenant': 'acme' },
  axios: { timeout: 10_000 },
});

// or send through an instance of your own
const instance = axios.create({ timeout: 10_000 });
const sameClient = createApiClient({
  baseURL: 'https://api.example.com',
  axios: instance,
});
```

- **The config's keys apply first**, and the instance's defaults fill in what they don't set. An
  absolute `baseURL` in the config wins over the instance's, and a relative one, such as `/api`,
  is added to the instance's. Headers are merged, and a header both set is the config's.
- **`credentials: 'include'`** sends cookies to another origin, as axios's `withCredentials`
  does.
- **`options`**, in the config and on a call, is
  [axios request config](https://axios.rest/pages/advanced/request-config), such as `timeout`.
  A header `false` in its `headers` leaves that header out.

Without `axios`, the client makes an instance of its own.

## The axios instance

Every call goes through the instance, which is always at `client.axios`:

```ts twoslash
import { createApiClient } from './generated/axios-client.js';
const client = createApiClient();
declare const token: string;
// ---cut---
client.axios.defaults.headers.common.Authorization =
  `Bearer ${token}`;
```

What you set on it applies to every later call: its defaults, its
[interceptors](https://axios.rest/pages/advanced/interceptors), its adapter.

Read results and errors from the call, or with the client's own
[interceptors](./calls.md#interceptors), not with axios's response interceptors. The client
decodes each response itself, so an axios response interceptor sees every status as a success,
with the body not yet decoded. The client's request interceptors run before axios's.

Calls, results, errors and interceptors are the same on every client: see
[Calling the API](./calls.md). A request that gets no response at all throws a
[`ConnectionError`](./calls.md#errors), with axios's own error as its `cause`.
