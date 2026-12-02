import { z } from 'zod';
import router from '../router';

export default router.query({
  output: z.object({
    venueId: z.string(),
    tableId: z.number(),
    venue: z.string(),
    tenant: z.string().optional(),
  }),
  handler: ({ path, venues, tenant }) => ({
    venueId: path.venueId,
    tableId: path.tableId,
    venue: venues.nameOf(path.venueId),
    tenant,
  }),
});
