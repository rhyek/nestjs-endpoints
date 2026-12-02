```ts twoslash
// @filename: src/endpoints/teams/router.ts
import { DbModule } from '../../db/db.module.js';
import { DbService } from '../../db/db.service.js';
import rootRouter from '../router.js';

export default rootRouter.subrouter({
  imports: [DbModule],
  context: {
    inject: { db: DbService },
  },
});
// @filename: src/endpoints/teams/$teamId/router.sample.ts
import type { NestExpressApplication } from '@nestjs/platform-express';
import { z } from 'zod';
import teamsRouter from '../router.js';

declare module 'nestjs-endpoints' {
  interface Register {
    app: NestExpressApplication;
  }
}
// ---cut---
export default teamsRouter.subrouter({
  context: {
    path: z.object({ teamId: z.uuid() }),
  },
  interceptors: [
    async ({ context, req, res, next }) => {
      const started = Date.now();
      await next();
      const took = Date.now() - started;
      console.log(`team ${context.path.teamId}: ${took}ms`);
    },
  ],
});
```
