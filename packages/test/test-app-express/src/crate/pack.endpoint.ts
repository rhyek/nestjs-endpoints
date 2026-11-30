import { z } from 'zod';
import router from './router';
import { size } from './size';
import { Tenant } from './tenant';

export default router.mutation({
  input: z.object({ size }),
  inject: { tenant: Tenant },
  handler: () => ({}),
});
