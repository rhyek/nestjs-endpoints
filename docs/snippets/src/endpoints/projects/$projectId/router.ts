import { z } from 'zod';
import projectsRouter from '../router.js';

export default projectsRouter.subrouter({
  context: {
    path: z.object({ projectId: z.uuid() }),
  },
});
