import { z } from 'zod';
import venues from '../router';

// A subrouter of the venues router, with its context. It declares the
// parameter of the `$eventId` folder its endpoints are in.
export default venues.subrouter({
  context: {
    path: z.object({ eventId: z.coerce.number() }),
  },
});
