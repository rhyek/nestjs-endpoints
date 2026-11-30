import { z } from 'zod';
import router from './router.js';

export default router.query({
  output: z.object({ id: z.string(), name: z.string() }),
  handler: ({ path, projects, user }) => projects.find(path.projectId, user.id),
});
