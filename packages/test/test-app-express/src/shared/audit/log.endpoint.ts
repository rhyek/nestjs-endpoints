import { z } from 'zod';
import router from './router';

export default router.query({
  method: 'get',
  output: z.object({ tenant: z.string() }).loose(),
  handler: ({ tenants, tenant }) => ({ tenant: tenants.nameOf(tenant) }),
});
