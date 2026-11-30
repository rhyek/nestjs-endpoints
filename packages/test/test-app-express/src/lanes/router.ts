import { router } from 'nestjs-endpoints';
import { ran } from '../ran.middleware';

// The top of a tree for what a router's middleware runs for. It leaves three routes out: one
// of its own, given with a slash; one of a subrouter; one of a router two routers down, under
// one with no endpoint of its own.
export default router({
  baseRoute: 'lanes',
  middleware: [ran('lanes'), { exclude: ['/open', ':id/inner/skip', 'plain/kid/skipped'] }],
});
