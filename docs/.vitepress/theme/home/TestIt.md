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
// @filename: src/endpoints/teams/$teamId/members/find.endpoint.ts
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { members } from '../../../../db/schema.js';
import teamRouter from '../router.js';

export default teamRouter.query({
  input: z.object({ email: z.email() }),
  handler: ({ path, input, db }) =>
    db.query.members.findFirst({
      where: and(
        eq(members.teamId, path.teamId),
        eq(members.email, input.email),
      ),
    }),
});
// @filename: src/endpoints/teams/$teamId/members/find.sample.ts
declare function test(name: string, run: () => Promise<void>): void;
declare function expect(value: unknown): { toMatchObject(expected: object): void };
// ---cut---
import { Test } from '@nestjs/testing';
import teamRouter from '../router.js';
import findEndpoint from './find.endpoint.js';

test('finds a member by email', async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [teamRouter],
  }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();

  const member = await app.get(findEndpoint).invoke({
    path: { teamId: '0b9e2c4a-6f1d-4e8b-9a3c-5d7f1e2b8c60' },
    input: { email: 'ada@example.com' },
  });

  expect(member).toMatchObject({ email: 'ada@example.com' });
});
```
