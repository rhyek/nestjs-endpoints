import { z } from 'zod';
import router from '../router';

// What its router injects, and what the workspace router above it does.
export default router.query({
  output: z.object({ billing: z.string(), workspace: z.string(), tenant: z.string() }),
  handler: ({ billing, workspace, tenant }) => ({
    billing: billing.name(),
    workspace: workspace.name(),
    tenant,
  }),
});
