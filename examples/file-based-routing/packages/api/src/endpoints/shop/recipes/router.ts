import router from '../router';
import { RecipesRepository } from './repository.service';

// A subrouter of the shop's: URL prefix becomes /shop/recipes and the SDK
// namespace chain becomes ['shop', 'recipes'] → `client.shop.recipes.*`.
export default router.subrouter({
  providers: [RecipesRepository],
  namespace: true,
  description: 'Recipe catalog and authoring.',
});
