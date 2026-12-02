import { ParseIntPipe, Query } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import { OtherBooksService } from '../books';
import ledger from '../router';
import { flow, given, nest } from '../seen';
import { Allowed } from '../values';

// Under the ledger router: its own path parameter, strictly, another provider under a key the
// ledger router gives too, and two request values, one with a pipe and one that may refuse a
// request as it is read. Its `middleware` leaves one endpoint out, and its async interceptor
// runs for that one too.
export default ledger.subrouter({
  providers: [OtherBooksService],
  context: {
    path: z.strictObject({ ledgerId: z.coerce.number() }),
    inject: { books: OtherBooksService },
    injectOnRequest: {
      limit: decorated<number | undefined>(Query('limit', new ParseIntPipe({ optional: true }))),
      allowed: decorated<boolean>(Allowed()),
    },
  },
  middleware: [
    // NestJS's own: what `exclude` leaves a route out of.
    (_req: unknown, _res: unknown, next: () => void) => {
      nest.push('one');
      next();
    },
    { exclude: ['skipped'] },
  ],
  interceptors: [
    async ({ context, next }) => {
      const { ledgerId } = context.path;
      given.push({
        router: 'one',
        books: context.books.name,
        instance: context.books.number,
        path: context.path,
        limit: context.limit,
      });
      flow.push(`one ${ledgerId} before`);
      await next();
      flow.push(`one ${ledgerId} after`);
    },
  ],
});
