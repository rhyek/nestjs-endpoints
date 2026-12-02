import { router } from 'nestjs-endpoints';
import { ShopService } from './shop.service';

export default router({
  // Its own endpoint files are in `_endpoints/`, a folder its URLs leave out; 'category',
  // 'cart', and 'recipes' each contain the `router.ts` of one of its subrouters.
  baseRoute: 'shop',
  providers: [ShopService],
  // Namespace mirrors baseRoute: segment 'shop'.
  namespace: true,
});
