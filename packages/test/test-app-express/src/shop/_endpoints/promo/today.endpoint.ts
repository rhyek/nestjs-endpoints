import { z } from 'zod';
import router from '../../router';
import { ShopService } from '../../shop.service';

export default router.query({
  output: z.object({ code: z.string() }),
  inject: { shop: ShopService },
  handler: ({ shop }) => shop.promoToday(),
});
