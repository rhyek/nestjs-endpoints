---
description: What nestjs-endpoints replaces in a NestJS app, what it leaves alone, and what it asks of you.
---

# Why nestjs-endpoints

In a NestJS app a route is described several times: in decorators, in DTOs or schemas, in
parameter and return types, and again in the front end. Each copy can drift from the others.

nestjs-endpoints has you describe a route once, in one file, and derives the rest.

## The same route, twice

Here is a route that creates an order, as a NestJS controller that validates with Zod. It
relies on NestJS's `StandardSchemaValidationPipe` being bound globally, in `main.ts`:

```ts twoslash
// @filename: src/orders/orders.sample.ts
import { OrdersService } from '../endpoints/orders/orders.service.js';
// ---cut---
import {
  Body,
  Controller,
  HttpCode,
  Post,
  SerializeOptions,
  StandardSchemaSerializerInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';

const createOrderInput = z.object({
  productId: z.string(),
  quantity: z.number().int().min(1),
});

const createOrderOutput = z.object({
  id: z.number(),
  status: z.enum(['pending', 'paid', 'cancelled']),
});

@Controller('orders')
@UseInterceptors(StandardSchemaSerializerInterceptor)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post('create')
  @HttpCode(200)
  @SerializeOptions({ schema: createOrderOutput })
  create(
    @Body({ schema: createOrderInput })
    input: z.output<typeof createOrderInput>,
  ) {
    return this.orders.create(input);
  }
}
```

And as an <Endpoint>endpoint</Endpoint>:

```ts twoslash
// @filename: src/endpoints/orders/create.sample.ts
// ---cut---
// src/endpoints/orders/create.endpoint.ts
import { endpoint, z } from 'nestjs-endpoints';
import { OrdersService } from './orders.service.js';

export default endpoint.mutation({
  input: z.object({
    productId: z.string(),
    quantity: z.number().int().min(1),
  }),
  output: z.object({
    id: z.number(),
    status: z.enum(['pending', 'paid', 'cancelled']),
  }),
  inject: { orders: OrdersService },
  handler: ({ input, orders }) => orders.create(input),
});
```

## A client for the front end

The same schemas generate a typed client for your front end: an [axios](../clients/axios.md)
client, or a [React Query](../clients/react-query.md) client with a hook for every
<Endpoint>endpoint</Endpoint>. Here is a component that calls `POST /orders/create`:

```tsx twoslash
import { useApiClient } from './generated/react-query-client.js';
// ---cut---
export function BuyButton({ productId }: { productId: string }) {
  const client = useApiClient();
  const create = client.orders.useCreate();

  if (create.data) {
    return <p>Order #{create.data.id} is {create.data.status}</p>;
  }
  return (
    <button
      disabled={create.isPending}
      onClick={() =>
        create.mutate({ body: { productId, quantity: 1 } })
      }
    >
      Buy
    </button>
  );
}
```

The request body and the response are typed from `input` and `output`, so a change to either
reaches the front end as a type error. See [Generating clients](../clients/codegen.md).

## Declared once for a folder

In NestJS, a guard or an interceptor is global or repeated on each controller, and each controller
injects its own providers and declares its own path parameters. There's no way to share them
across a path-scoped slice of your API. A router declares them once, for all its
<Endpoint>endpoints</Endpoint> and [child routers](./routers.md#nested-routers):

```ts
// src/endpoints/teams/$teamId/router.ts
import { EndpointRouter, z } from 'nestjs-endpoints';

export default EndpointRouter.create({
  imports: [DbModule],
  providers: [TeamsService],
  context: {
    params: z.object({ teamId: z.uuid() }),
    inject: { teams: TeamsService },
  },
  guards: [TeamMemberGuard],
  interceptors: [AuditInterceptor],
  middleware: [RequestIdMiddleware],
});
```

- **`imports` and `providers`** are the router's, as in a `@Module()`.
- **`context`** gives `params.teamId` and `teams` to the handler of every endpoint built with the
  router's `endpoint`, typed.
- **`guards`, `interceptors` and `middleware`** apply to every endpoint file under `$teamId/`,
  with nothing of its own to declare.

A router made with its `child()` inherits all of it, and the guards, interceptors and middleware
apply at any depth of nested routers. See [Router context](./router-context.md),
[Middleware, interceptors and guards](./routers.md#middleware-interceptors-and-guards), and
[What flows down](./what-flows-down.md) for details on how this applies to child routers.

## What you get

- **One file per endpoint**: its request, its response and the work between them, the
  [REPR pattern](https://www.apitemplatepack.com/docs/introduction/repr-pattern/). The handler
  does the work with what it injects, the database included; a service is for domain logic
  several endpoints share. See [Recommended architecture](./architecture.md).
- **[Types](./type-safety.md) and validation from the schemas**, for requests and responses.
- **[File-based routing](./file-based-routing.md)**, and [routers](./routers.md) that give a
  folder its own providers and guards, [which NestJS can't](#declared-once-for-a-folder).
- **[Faster validation](./performance.md)**, and a [typed client](../clients/codegen.md) for
  axios or React Query.

It leaves NestJS alone: an <Endpoint>endpoint</Endpoint> is a controller class. See
[How it fits NestJS](./nestjs.md).

## What it asks of you

It is opinionated in a few places:

- **Endpoints are `POST`s with a JSON body, unless you say otherwise.** The API reads as a set of
  operations (`/orders/create`, `/orders/list`) more than as REST resources. An endpoint that
  needs another method [sets `method`](./endpoints.md#http-method).
- **Zod is the schema library.** Zod 4.1 or later.
- **ESM only.** The project needs `"type": "module"`.
- **File-based routing needs the files on disk.** A build that bundles the app into one file
  (Webpack, `nest build --webpack`) is [not supported](./file-based-routing.md#builds).

## Where the ideas come from

nestjs-endpoints is inspired by [FastEndpoints](https://fast-endpoints.com/) for .NET, by
[tRPC](https://trpc.io/), and by the file-based routing of
[TanStack Router](https://tanstack.com/router).
