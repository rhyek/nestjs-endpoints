```ts twoslash
// @filename: src/endpoints/teams/router.sample.ts
import { DbModule } from '../../db/db.module.js';
import { DbService } from '../../db/db.service.js';
// ---cut---
import rootRouter from '../router.js';

export default rootRouter.subrouter({
  imports: [DbModule],
  context: {
    inject: { db: DbService },
  },
});
```
