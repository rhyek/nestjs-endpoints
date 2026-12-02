import { Version } from '@nestjs/common';
import router from './router';

// A version of its own: in an app with versions in its URLs, it is under `/v2` only.
export default router.query({
  decorators: [Version('2')],
  handler: ({ path }) => 'versioned ' + path.id,
});
