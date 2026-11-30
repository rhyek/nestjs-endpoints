import { Headers } from '@nestjs/common';
import { decorated, router } from 'nestjs-endpoints';
import { AuditService } from './audit.service';
import { WorkspaceService } from './workspace.service';

// Injects into every endpoint it owns. Its endpoints use both ways of
// reaching the router's builders: `router.query` through the default
// import, and the `query` re-exported here.
const workspace = router({
  baseRoute: 'workspace',
  namespace: true,
  providers: [WorkspaceService, AuditService],
  context: {
    inject: { workspace: WorkspaceService },
    injectOnRequest: { tenant: decorated<string>(Headers('x-tenant')) },
  },
});
export const { query } = workspace;
export default workspace;
