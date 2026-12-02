import { z } from 'zod';
import shared from '../router';
import { Visits, visitsProvider } from '../visits';

// Provides only what is its own: `Access` and the clock are its parent's.
export default shared.subrouter({
  providers: [visitsProvider],
  context: {
    inject: { visits: Visits },
    path: z.object({ id: z.coerce.number() }),
  },
});
