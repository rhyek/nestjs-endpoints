import shop from '../router';
import { RecipesRepository } from './repository.service';

export default shop.subrouter({
  providers: [RecipesRepository],
  // Nested namespace segment — the full chain for endpoints under here
  // becomes ['shop', 'recipes'].
  namespace: true,
});
