---
description: One endpoint that uses most options at once - path parameters, headers, a result union, a guard, injection, an async interceptor, state, methods and lifecycle hooks.
---

# A full endpoint

Most endpoints need only a few options. This one uses most of them: a path parameter, a header,
a result union, a guard, injected providers and a per-request value, an async interceptor, and
state, methods and lifecycle hooks of its own.

```ts twoslash
// @filename: src/endpoints/orders/$orderId.refund.sample.ts
import { Logger } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import { AdminGuard } from '../../auth/admin.guard.js';
import {
  CurrentUser,
  type User,
} from '../../auth/current-user.decorator.js';
import { PaymentsService } from '../../payments/payments.service.js';
import { OrdersService } from './orders.service.js';
import router from './router.js';
// ---cut---
// src/endpoints/orders/$orderId.refund.endpoint.ts
//   →  POST /orders/:orderId/refund
const logger = new Logger('Refunds');

export default router.mutation({
  summary: 'Refund an order',
  path: z.object({ orderId: z.coerce.number() }),
  headers: z.object({ 'idempotency-key': z.uuid() }),
  input: z.object({ reason: z.string().min(1) }),
  output: z.discriminatedUnion('result', [
    z.object({
      result: z.literal('refunded'),
      amount: z.number(),
    }),
    z.object({ result: z.literal('not-paid') }),
  ]),
  guards: [AdminGuard],
  inject: { orders: OrdersService, payments: PaymentsService },
  injectOnRequest: { user: decorated<User>(CurrentUser()) },
  interceptors: [
    async ({ context, next }) => {
      const started = Date.now();
      await next();
      const took = Date.now() - started;
      logger.log(`order ${context.path.orderId}: ${took}ms`);
    },
  ],
  // the amount refunded under each idempotency key, for a retry
  properties: () => ({ refunded: new Map<string, number>() }),
  methods: {
    refund(orderId: number, reason: string, by: User) {
      this.payments.refund(orderId, reason, by.id);
      return this.orders.find(orderId).total;
    },
  },
  lifecycle: {
    onModuleInit() {
      logger.log('Taking refunds');
    },
    onModuleDestroy() {
      this.refunded.clear();
    },
  },
  handler({ path, headers, input, user }) {
    const key = headers['idempotency-key'];
    const earlier = this.refunded.get(key);
    if (earlier !== undefined) {
      return { result: 'refunded', amount: earlier };
    }
    if (this.orders.find(path.orderId).status !== 'paid') {
      return { result: 'not-paid' };
    }
    const amount = this.refund(path.orderId, input.reason, user);
    this.refunded.set(key, amount);
    return { result: 'refunded', amount };
  },
});
```

Each part has its page: [the request](./endpoints.md#the-request),
[typed result unions](./result-unions.md),
[dependency injection](./dependency-injection.md),
[async interceptors](./async-interceptors.md) and
[state and lifecycle](./state-and-lifecycle.md).
