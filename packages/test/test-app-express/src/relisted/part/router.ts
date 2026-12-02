import { router } from 'nestjs-endpoints';
import { contexts } from '../seen';

// A router with async interceptor that an app loads a subrouter of by itself, and that a
// router made afterwards then lists in `externalRouters`: too late for that subrouter.
export default router({
  baseRoute: 'relisted',
  interceptors: [
    async ({ context, next }) => {
      const given = context as Record<string, { name?: string } | undefined>;
      contexts.push(
        Object.fromEntries(Object.keys(given).map((key) => [key, String(given[key]?.name)])),
      );
      await next();
    },
  ],
});
