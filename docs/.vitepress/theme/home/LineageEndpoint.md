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
// @filename: src/endpoints/teams/$teamId/router.ts
import { z } from 'zod';
import teamsRouter from '../router.js';

export default teamsRouter.subrouter({
  context: {
    path: z.object({ teamId: z.uuid() }),
  },
});
// @filename: src/endpoints/teams/$teamId/members/find.sample.ts
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { members } from '../../../../db/schema.js';
// ---cut---
import teamRouter from '../router.js';

export default teamRouter.query({
  input: z.object({ email: z.email() }),
  handler: ({ path, input, db }) =>
    //        ^?
    db.query.members.findFirst({
      where: and(
        eq(members.teamId, path.teamId),
        eq(members.email, input.email),
      ),
    }),
});
```
