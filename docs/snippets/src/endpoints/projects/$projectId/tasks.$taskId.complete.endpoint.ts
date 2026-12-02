import { z } from 'zod';
import router from './router.js';

export default router.mutation({
  path: z.object({ taskId: z.coerce.number() }),
  output: z.object({ done: z.boolean() }),
  handler: ({ path, projects, user }) =>
    projects.completeTask(path.projectId, path.taskId, user.id),
});
