import { z } from 'zod';
import { query } from '../../router';

export default query({
  output: z.object({
    workspace: z.string(),
    tenant: z.string().optional(),
  }),
  handler: ({ workspace, tenant }) => ({
    workspace: workspace.name(),
    tenant,
  }),
});
