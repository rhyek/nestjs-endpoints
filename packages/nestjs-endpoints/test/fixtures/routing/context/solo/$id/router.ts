import { z } from 'zod';
import solo from '../router';

export default solo.subrouter({
  context: {
    path: z.object({ id: z.coerce.number() }),
  },
});
