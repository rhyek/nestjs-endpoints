import shop from '../router';
import { CategoryService } from './category.service';

export default shop.subrouter({
  // baseRoute omitted — 'shop/category':
  //   parent shop's baseRoute ('shop') + this module's folder name ('category').
  providers: [CategoryService],
  namespace: true,
});
