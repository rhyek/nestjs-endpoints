import { z } from 'zod';
import clinics from '../router';

export default clinics.subrouter({
  context: {
    path: z.object({ clinicId: z.uuid() }),
  },
});
