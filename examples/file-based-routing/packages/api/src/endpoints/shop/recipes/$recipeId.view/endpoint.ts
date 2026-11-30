import { z } from 'zod';
import { RecipesRepository } from '../repository.service';
import router from '../router';

// File-based routing: a `$`-prefixed segment becomes a path parameter
// and a `.` inside one filename/folder splits into multiple URL segments.
// Folder: shop/recipes/$recipeId.view/  →  URL: /shop/recipes/:recipeId/view
// SDK:    client.shop.recipes.useView({ path: { recipeId } })
//         — `:recipeId` drops out of the method name; the `path` group
//           conveys it.
export default router.query({
  path: z.object({
    // Path params arrive as strings — coerce to the type you want.
    recipeId: z.coerce.number(),
  }),
  output: z.object({
    id: z.number(),
    name: z.string(),
  }),
  inject: {
    recipes: RecipesRepository,
  },
  handler: ({ path, recipes }) => recipes.find(path.recipeId),
});
