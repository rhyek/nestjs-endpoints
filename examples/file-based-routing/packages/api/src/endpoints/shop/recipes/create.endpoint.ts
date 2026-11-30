import { z } from 'zod';
import { RecipesRepository } from './repository.service';
import router from './router';

// POST /shop/recipes/create → client.shop.recipes.useCreate()
export default router.mutation({
  input: z.object({
    name: z.string().min(1),
  }),
  output: z.object({
    id: z.number(),
    name: z.string(),
  }),
  inject: {
    recipes: RecipesRepository,
  },
  handler: ({ input, recipes }) => recipes.add(input.name),
});
