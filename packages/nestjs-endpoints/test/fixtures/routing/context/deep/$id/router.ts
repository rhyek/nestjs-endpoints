import { z } from 'zod';
import deep from '../router';

export default deep.subrouter({
  context: {
    path: z.object({ id: z.coerce.number() }),
  },
});
