import { z } from 'zod';
import { RecipesRepository } from '../repository.service';
import router from '../router';

// File:  shop/recipes/edit/$recipeId.endpoint.ts
// URL:   PATCH /shop/recipes/edit/:recipeId
// SDK:   client.shop.recipes.useEdit() — mutate with { path: { recipeId }, body: { name } }
export default router.mutation({
  method: 'patch',
  path: z.object({
    recipeId: z.coerce.number(),
  }),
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
  handler: ({ path, input, recipes }) =>
    recipes.rename(path.recipeId, input.name),
});
