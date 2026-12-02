import { z } from 'zod';
import { RecipesRepository } from './repository.service';
import router from './router';

export default router.query({
  input: z.object({
    name: z.string(),
  }),
  output: z.object({
    id: z.number(),
    name: z.string(),
  }),
  inject: {
    recipesRepository: RecipesRepository,
  },
  handler: ({ input, recipesRepository }) => {
    return recipesRepository.add(input.name);
  },
});
