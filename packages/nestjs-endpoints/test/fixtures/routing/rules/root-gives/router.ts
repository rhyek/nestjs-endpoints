import { z } from 'zod';
import { router } from '../../../../../src/endpoint-router';
import { Access } from '../access';

export default router({
  providers: [Access],
  context: {
    inject: { access: Access },
    path: z.object({ tenant: z.string() }),
  },
});
