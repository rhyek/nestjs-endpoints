import { z } from 'zod';
import { RecipesRepository } from './repository.service';
import router from './router';

export default router.query({
  output: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
    }),
  ),
  inject: {
    recipesRepository: RecipesRepository,
  },
  handler: ({ recipesRepository }) => {
    return recipesRepository.recipes;
  },
});
