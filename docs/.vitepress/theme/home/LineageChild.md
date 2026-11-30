```ts twoslash
// @filename: src/endpoints/teams/router.ts
import { DbModule } from '../../db/db.module.js';
import { DbService } from '../../db/db.service.js';
import rootRouter from '../router.js';

export default rootRouter.subrouter({
  imports: [DbModule],
  context: { inject: { db: DbService } },
});
// @filename: src/endpoints/teams/$teamId/router.sample.ts
import { z } from 'zod';
// ---cut---
import teamsRouter from '../router.js';

export default teamsRouter.subrouter({
  context: { path: z.object({ teamId: z.uuid() }) },
});
```
