import { router } from 'nestjs-endpoints';
import { z } from 'zod';

// Not part of the app: it declares a path parameter that the URL of its
// endpoint does not have, which fails when it sets the endpoint up.
export default router({
  baseRoute: 'misplaced',
  context: {
    path: z.object({ venueId: z.uuid() }),
  },
});
