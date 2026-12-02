import { z } from 'zod';
import { RecipesRepository } from './repository.service';
import router from './router';

// HEAD /recipes/:recipeId/exists: 200, or the 404 `find` throws.
export default router.query({
  method: 'head',
  path: z.object({
    recipeId: z.coerce.number(),
  }),
  inject: {
    recipesRepository: RecipesRepository,
  },
  handler: ({ path, recipesRepository }) => {
    recipesRepository.find(path.recipeId);
  },
});
