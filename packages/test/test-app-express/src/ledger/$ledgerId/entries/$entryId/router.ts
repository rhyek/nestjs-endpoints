import { z } from 'zod';
import one from '../../router';

// A path parameter of its own, under a router whose path is strict.
export default one.subrouter({
  context: { path: z.object({ entryId: z.coerce.number() }) },
});
