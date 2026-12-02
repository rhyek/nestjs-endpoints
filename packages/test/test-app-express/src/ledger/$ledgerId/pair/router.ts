import { OtherBooksService } from '../../books';
import { flow, given } from '../../seen';
import one from '../router';

// Lists a provider the router above gives again, for an instance of its own, and has two
// async interceptor.
export default one.subrouter({
  providers: [OtherBooksService],
  interceptors: [
    async ({ context, next }) => {
      given.push({
        router: 'pair',
        instance: context.books.number,
        // Of the routers above it: the path of the one, a request value of the other.
        ledger: context.path.ledgerId,
        tenant: context.tenant,
      });
      flow.push('first before');
      await next();
      flow.push('first after');
    },
    async ({ next }) => {
      flow.push('second before');
      await next();
      flow.push('second after');
    },
  ],
});
