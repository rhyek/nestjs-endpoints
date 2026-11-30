import { z } from 'zod';
import router from '../../router';

export default router.query({
  method: 'get',
  path: z.object({ itemId: z.coerce.number() }),
  query: z.object({ verbose: z.stringbool().optional() }),
  output: z.object({ item: z.number(), clinic: z.number(), tenant: z.string() }).loose(),
  handler: ({ path, tenants, tenant }) => ({
    item: path.itemId,
    // The path parameter of the router that lists this one, which it validates.
    clinic: (path as unknown as { clinicId: number }).clinicId,
    tenant: tenants.nameOf(tenant),
  }),
});
