import { router } from 'nestjs-endpoints';

// Not part of the app: the router in `lost/` is a subrouter of another router,
// which fails when this one finds it.
export default router({ baseRoute: 'misnested' });
