import { z } from 'zod';
import { CategoryService } from '../category.service';
import router from '../router';

export default router.query({
  output: z.array(z.object({ id: z.number(), name: z.string() })),
  inject: { categories: CategoryService },
  handler: ({ categories }) => categories.list(),
});
