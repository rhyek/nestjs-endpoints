import { z } from 'zod';
import router from './router';
import { size } from './size';
import { Tenant } from './tenant';

export default router.query({
  output: z.object({ size }),
  inject: { tenant: Tenant },
  handler: () => ({ size: { cm: 1, unit: 'cm' } }),
});
