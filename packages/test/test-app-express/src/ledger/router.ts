import {
  ForbiddenException,
  GoneException,
  Headers,
  ParseIntPipe,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { decorated, router } from 'nestjs-endpoints';
import { BooksService } from './books';
import { scope } from './scope';
import { flow, given, last } from './seen';
import { Page, Role, Tenant } from './values';

// The top of a tree whose routers have async interceptors: functions that run around the
// rest of a request, with what their router gives its endpoints. The `x-case` header picks
// what this router's first function does.
export default router({
  baseRoute: 'ledger',
  providers: [BooksService],
  context: {
    inject: { books: BooksService, adapterHost: HttpAdapterHost },
    injectOnRequest: {
      kind: decorated<string | undefined>(Headers('x-case')),
      tenant: decorated<string | undefined>(Tenant()),
      role: decorated<string | undefined>(Role()),
      page: decorated<number | undefined>(Page(new ParseIntPipe({ optional: true }))),
      request: decorated<unknown>(Req()),
    },
  },
  interceptors: [
    async ({ context, req, res, next }) => {
      const { kind } = context;
      last.request = req;
      given.push({
        router: 'ledger',
        books: context.books.name,
        tenant: context.tenant,
        role: context.role,
        page: context.page,
        sameRequest: context.request === req,
        hasPath: 'path' in context,
      });
      if (kind === 'no-next') {
        return;
      }
      // What it returns in place of the endpoint's answer.
      if (kind === 'replace-object') {
        await next();
        return { replaced: true };
      }
      if (kind === 'replace-text') {
        await next();
        return 'replaced';
      }
      if (kind === 'replace-null') {
        await next();
        return null;
      }
      if (kind === 'pass-on') {
        return next();
      }
      if (kind === 'wrap') {
        return { wrapped: await next() };
      }
      if (kind === 'cached') {
        // No `next()`: the answer, as a cache gives one, and the handler never runs.
        return { cached: true };
      }
      if (kind === 'recover') {
        try {
          await next();
        } catch {
          return { recovered: true };
        }
        return undefined;
      }
      if (kind === 'twice') {
        await next();
        await next();
        return;
      }
      if (kind === 'scope') {
        await scope.run({ from: 'middleware' }, () => next());
        return;
      }
      if (kind === 'unawaited') {
        // Not awaited, and nothing thrown: the request is still the endpoint's.
        void next();
        return;
      }
      if (kind === 'twice-unawaited') {
        void next();
        void next();
        return;
      }
      if (kind === 'status-before') {
        // Replaced: the endpoint sets its own as its handler returns.
        context.adapterHost.httpAdapter.status(res, 202);
        await next();
        return;
      }
      if (kind === 'status-after') {
        await next();
        // The response's: nothing sets another after it.
        context.adapterHost.httpAdapter.status(res, 202);
        return;
      }
      if (kind === 'replace-stream') {
        await next();
        return new StreamableFile(Buffer.from('bytes'), { type: 'text/plain' });
      }
      if (kind === 'status-cached') {
        // Kept: no handler runs to set the endpoint's.
        context.adapterHost.httpAdapter.status(res, 202);
        return { cached: true };
      }
      if (kind === 'late') {
        // Returns nothing, and calls `next()` once it has: too late.
        setTimeout(() => void next(), 5);
        return;
      }
      if (kind === 'cached-late') {
        setTimeout(() => void next(), 5);
        return { cached: true };
      }
      if (kind === 'detached') {
        // Not awaited: what it rejects with is no one's to catch here.
        void next();
        throw new ForbiddenException('detached');
      }
      flow.push('before');
      try {
        const result = await next();
        flow.push(`after ${JSON.stringify(result)}`);
        context.adapterHost.httpAdapter.setHeader(res, 'x-after', 'set');
      } catch (error) {
        flow.push(`caught ${(error as Error).message}`);
        if (kind === 'replace') {
          throw new GoneException();
        }
        if (kind !== 'swallow') {
          throw error;
        }
      }
    },
    // Not `async`: what it throws, it throws as it is called.
    ({ context, next }) => {
      if (context.kind === 'sync-throw') {
        throw new ForbiddenException('sync');
      }
      return next();
    },
  ],
});
