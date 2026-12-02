import router from '../router';

// A subrouter of the root: URL prefix /shop, from its folder.
// namespace: true → SDK bucket `client.shop.*` (inferred from folder name).
export default router.subrouter({
  namespace: true,
  description:
    'Shop surface. Groups the storefront homepage, catering bookings, and the recipes sub-module.',
});
