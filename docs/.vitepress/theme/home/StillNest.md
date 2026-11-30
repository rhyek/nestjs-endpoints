```ts twoslash
// @filename: src/endpoints/orders/$orderId.refund.sample.ts
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import { AdminGuard } from '../../auth/admin.guard.js';
import { CurrentUser, type User } from '../../auth/current-user.decorator.js';
import { PaymentsService } from '../../payments/payments.service.js';
import router from './router.js';
// ---cut---
export default router.mutation({
  path: z.object({ orderId: z.coerce.number() }),
  input: z.object({ reason: z.string() }),
  output: z.object({ refunded: z.boolean() }),
  // Guards, as @UseGuards() takes them; interceptors too.
  guards: [AdminGuard],
  // Providers, as a constructor would inject them.
  inject: { payments: PaymentsService },
  // Per-request values, as parameter decorators would.
  injectOnRequest: { user: decorated<User>(CurrentUser()) },
  handler: ({ path, input, payments, user }) =>
    payments.refund(path.orderId, input.reason, user.id),
});
```
