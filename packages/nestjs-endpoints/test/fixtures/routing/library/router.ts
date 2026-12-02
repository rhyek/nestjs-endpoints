import { router } from '../../../../src/endpoint-router';

// A router as a library exports one: an app lists it in the `externalRouters` of one of its own.
export default router({ baseRoute: 'library', namespace: true });
