import { z } from 'zod';
import { RecipesRepository } from '../repository.service';
import router from '../router';

export const recipeParams = z.object({
  recipeId: z.coerce.number(),
});

export const recipeInput = z.object({
  name: z.string(),
});

export default router.mutation({
  method: 'patch',
  path: recipeParams,
  input: recipeInput,
  output: z.object({
    id: z.number(),
    name: z.string(),
  }),
  inject: {
    recipesRepository: RecipesRepository,
  },
  handler: ({ path, input, recipesRepository }) => {
    return recipesRepository.update(path.recipeId, input);
  },
});
