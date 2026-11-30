import { router } from '../../../../src/endpoint-router';
import { hooks, RootGuard } from './log';

// The root of the tree: every router under it is a subrouter of the one above it.
export default router({ guards: [RootGuard], ...hooks('root') });
