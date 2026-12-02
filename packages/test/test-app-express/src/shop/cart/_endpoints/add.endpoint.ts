import { z } from 'zod';
import { CartService } from '../cart.service';
import router from '../router';

export default router.query({
  input: z.object({ item: z.string() }),
  output: z.object({ added: z.string() }),
  inject: { cart: CartService },
  handler: ({ input, cart }) => cart.add(input.item),
});
