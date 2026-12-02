import shop from '../router';
import { CartService } from './cart.service';

export default shop.subrouter({
  providers: [CartService],
  // Nested namespace under 'shop' → chain becomes ['shop', 'cart'].
  namespace: true,
});
