import { router } from 'nestjs-endpoints';

// Not part of the app: its endpoint is built with another router's
// `query()`, which fails when this router finds it.
export default router({ baseRoute: 'misrouted' });
