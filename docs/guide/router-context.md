---
description: Router context — path parameters and injections a router declares once, for every endpoint under it and for its subrouters.
---

# Router context

A router's context is what it gives the handler of every endpoint under it: path parameters,
providers and per-request values. You declare each once, in the router's `context`, with the
options an endpoint has for them: `path`, `inject` and `injectOnRequest`.

```
src/endpoints/projects/
├── router.ts             context: inject, injectOnRequest
├── projects.service.ts
├── list.endpoint.ts
└── $projectId/
    ├── router.ts         context: path (projectId)
    ├── view.endpoint.ts
    └── tasks.$taskId.complete.endpoint.ts
```

No endpoint in that tree declares `projectId`, the service or the current user. Each handler
receives all three, typed.

## On a router

```ts twoslash
// @filename: src/endpoints/projects/router.sample.ts
import { decorated } from 'nestjs-endpoints';
import { CurrentUser, type User } from '../../auth/current-user.decorator.js';
import { ProjectsService } from './projects.service.js';
// ---cut---
// src/endpoints/projects/router.ts
import rootRouter from '../router.js';

export default rootRouter.subrouter({
  providers: [ProjectsService],
  context: {
    inject: { projects: ProjectsService },
    injectOnRequest: { user: decorated<User>(CurrentUser()) },
  },
});
```

An endpoint of the router, built with its `query()` or `mutation()`, receives the router's
context along with what it declares itself:

```ts twoslash
// @filename: src/endpoints/projects/list.sample.ts
import { z } from 'zod';
// ---cut---
// src/endpoints/projects/list.endpoint.ts
import projectsRouter from './router.js';

export default projectsRouter.query({
  output: z.array(z.object({ id: z.string(), name: z.string() })),
  handler: ({ projects, user }) => projects.listFor(user.id),
});
```

The router itself doesn't receive its context: it has its own [`inject`](./routers.md#own).

## Path parameters

A router's `context.path` is the path parameters of a folder: a plain
[`z.object()`](https://zod.dev/api#objects) whose keys are `:param`s in the URL of each of its
endpoints. With [file-based routing](./file-based-routing.md#path-parameters), put the router in the
folder that names the parameter:

```ts twoslash
// @filename: src/endpoints/projects/$projectId/router.sample.ts
import { z } from 'zod';
// ---cut---
// src/endpoints/projects/$projectId/router.ts
import projectsRouter from '../router.js';

export default projectsRouter.subrouter({
  context: { path: z.object({ projectId: z.uuid() }) },
});
```

```ts twoslash
// @filename: src/endpoints/projects/$projectId/view.sample.ts
import { z } from 'zod';
// ---cut---
// src/endpoints/projects/$projectId/view.endpoint.ts
import projectRouter from './router.js';

export default projectRouter.query({
  output: z.object({ id: z.string(), name: z.string() }),
  handler: ({ path, projects, user }) => {
    //        ^?
    return projects.find(path.projectId, user.id);
  },
});
```

An endpoint declares only its own parameters, and the handler receives both:

```ts twoslash
// @filename: src/endpoints/projects/$projectId/tasks.$taskId.complete.sample.ts
import { z } from 'zod';
// ---cut---
// src/endpoints/projects/$projectId/tasks.$taskId.complete.endpoint.ts
import projectRouter from './router.js';

export default projectRouter.mutation({
  path: z.object({ taskId: z.coerce.number() }),
  output: z.object({ done: z.boolean() }),
  handler: ({ path, projects, user }) => {
    //        ^?
    return projects.completeTask(
      path.projectId,
      path.taskId,
      user.id,
    );
  },
});
```

The router's parameters are validated with the endpoint's own, as one schema, and appear in the
endpoint's [`invoke()`](../reference/endpoint.md#invoke), its [OpenAPI](../clients/openapi.md)
operation and the generated clients' `path` group like its own.

A rule on the whole object, such as a router's
[`z.strictObject()`](https://zod.dev/api#zstrictobject) or
[`.refine()`](https://zod.dev/api#refine), applies only to the endpoints that add no parameters. One
that adds its own is validated by its own object's rules, with each of the router's keys still
checked by its schema. Put a rule on a key's schema to keep it everywhere.

## Subrouters

A subrouter has its parent's context too, through every level. See [What flows down](./what-flows-down.md#context).

## When two levels declare the same key

The most specific declaration wins: an endpoint's over its router's, and a subrouter's over
its parent's.

```ts
// The router's `user` is the full record;
// this endpoint only needs the id.
export default router.query({
  injectOnRequest: { user: decorated<number>(CurrentUserId()) },
  handler: ({ user }) => {
    // user: number
  },
});
```

A key in `inject` or `injectOnRequest` replaces an outer level's key of that name, whichever of
the two it was in. A path parameter an endpoint declares again is read with the endpoint's schema.

See the [router options reference](../reference/router.md) for every option.
