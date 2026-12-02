import { z } from 'zod';
import router from '../router';
import { ShopService } from '../shop.service';

export default router.query({
  output: z.object({ visitors: z.number() }),
  inject: { shop: ShopService },
  handler: ({ shop }) => shop.stats(),
});
