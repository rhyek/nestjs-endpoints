import { SetMetadata } from '@nestjs/common';
import { last } from '../seen';
import router from './router';

// What its own handler is given, to set beside what its routers' async interceptors was.
export default router.mutation({
  decorators: [SetMetadata('role', 'reader')],
  handler: ({ path, books, tenant, role, page, request }) => ({
    ledger: path.ledgerId,
    books: books.name,
    tenant,
    role,
    page,
    sameRequest: request === last.request,
  }),
});
