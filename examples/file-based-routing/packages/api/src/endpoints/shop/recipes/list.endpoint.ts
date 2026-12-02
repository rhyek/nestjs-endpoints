import { z } from 'zod';
import { RecipesRepository } from './repository.service';
import router from './router';

// POST /shop/recipes/list → client.shop.recipes.useList()
export default router.query({
  output: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
    }),
  ),
  inject: {
    recipes: RecipesRepository,
  },
  handler: ({ recipes }) => recipes.list(),
});
