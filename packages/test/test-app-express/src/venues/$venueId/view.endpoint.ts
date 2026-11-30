import { z } from 'zod';
import router from './router';

// Declares no path: `venueId` is its router's.
export default router.query({
  output: z.object({ venueId: z.string(), venue: z.string(), tenant: z.string().optional() }),
  handler: ({ path, venues, tenant }) => ({
    venueId: path.venueId,
    venue: venues.nameOf(path.venueId),
    tenant,
  }),
});
