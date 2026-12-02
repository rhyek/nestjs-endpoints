import { Headers } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import { AuditService } from '../audit.service';
import router from '../router';

export default router.query({
  output: z.object({
    workspace: z.string(),
    tenant: z.string(),
    agent: z.string(),
    audit: z.string(),
  }),
  inject: { audit: AuditService },
  injectOnRequest: { agent: decorated<string>(Headers('user-agent')) },
  handler: ({ workspace, tenant, agent, audit }) => ({
    workspace: workspace.name(),
    tenant,
    agent,
    audit: audit.trail(),
  }),
});
