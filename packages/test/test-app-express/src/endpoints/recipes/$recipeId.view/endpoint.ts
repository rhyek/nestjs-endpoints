import { z } from 'zod';
import { RecipesRepository } from '../repository.service';
import router from '../router';

export default router.query({
  path: z.object({
    recipeId: z.coerce.number(),
  }),
  output: z.object({
    id: z.number(),
    name: z.string(),
    ingredients: z.array(z.string()),
  }),
  inject: {
    recipesRepository: RecipesRepository,
  },
  handler: ({ path, recipesRepository }) => {
    return recipesRepository.find(path.recipeId);
  },
});
