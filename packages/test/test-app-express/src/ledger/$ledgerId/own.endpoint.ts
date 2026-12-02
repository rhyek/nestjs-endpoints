import { Headers } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import { BooksService } from '../books';
import { flow, given } from '../seen';
import router from './router';

// An async interceptor of its own, given what its handler is given: its routers' context, under
// its own `inject`, `injectOnRequest` and `path`. The `x-own` header picks what it does.
export default router.mutation({
  inject: { shelf: BooksService },
  injectOnRequest: { own: decorated<string | undefined>(Headers('x-own')) },
  path: z.object({ ledgerId: z.coerce.number().int() }),
  interceptors: [
    async ({ context, next }) => {
      given.push({
        router: 'own',
        path: context.path,
        books: context.books.name,
        shelf: context.shelf.name,
        tenant: context.tenant,
        own: context.own,
      });
      if (context.own === 'cached') {
        return { cached: 'by the endpoint' };
      }
      flow.push('own before');
      const answer = await next();
      flow.push('own after');
      return context.own === 'replace' ? { replaced: answer } : undefined;
    },
  ],
  handler: ({ path }) => {
    flow.push('handler');
    return { ledger: path.ledgerId };
  },
});
