Build the API for Trackline, a small issue tracker, in `apps/api`. It is an empty NestJS app
today. Keep all data in memory: no database, and losing it on a restart is fine. It listens on
`process.env.PORT`, 3000 when that is not set.

## Who is calling

- Three users exist from the start: `1` Ada, `2` Grace, `3` Linus.
- Every request says who it is from with an `x-user-id` header holding one of those ids. A
  request without it, or with an id that is no user, gets a `401`. The two public routes below
  need no header.
- The `/admin` routes are not for users: they need `x-admin-key: letmein`, and answer `403`
  without it. They need no `x-user-id`.

## Routes

Every route is a `POST` that takes a JSON body, except the two marked `GET`. Ids are positive
integers, counted from 1 for each kind of thing. An id in a URL that is not a positive integer
gets a `400`; one that names nothing gets a `404`. Names and titles are 1 to 80 characters,
comment bodies 1 to 2000; anything else in a body that doesn't fit what is described gets a `400`.

### Public

| Route | Answers |
| --- | --- |
| `GET /health` | `{ ok: true }` |
| `GET /share/:token` | The task a share link points at, `{ id, title, status }`. `404` for a token nobody made. A browser opens this one. |

### Workspaces

| Route | Body | Answers |
| --- | --- | --- |
| `/workspaces/create` | `{ name }` | `{ id }`. The caller becomes its member, with the role `owner`. |
| `/workspaces/list` | | `{ items: [{ id, name }] }`, the workspaces the caller is a member of. |
| `/workspaces/:workspaceId/view` | | `{ id, name, suspended }` |
| `/workspaces/:workspaceId/rename` | `{ name }` | `{ id, name }` |

Everything under `/workspaces/:workspaceId`, at any depth, is for that workspace's members only:
anyone else gets a `403`. A member whose role is `viewer` can call the routes that only read, and
gets a `403` from every route that changes something.

### Members

| Route | Body | Answers |
| --- | --- | --- |
| `/workspaces/:workspaceId/members/list` | | `{ items: [{ userId, name, role }] }` |
| `/workspaces/:workspaceId/members/invite` | `{ userId, role }`, role `editor` or `viewer` | `{ result: 'invited' }`, or `{ result: 'already_member', role }` with the role they have |
| `/workspaces/:workspaceId/members/:userId/change-role` | `{ role }`, role `owner`, `editor` or `viewer` | `{ userId, role }` |
| `/workspaces/:workspaceId/members/:userId/remove` | | `{ result: 'removed' }`, or `{ result: 'last_owner' }` when they are the only owner, who stays |

### Projects

| Route | Body | Answers |
| --- | --- | --- |
| `/workspaces/:workspaceId/projects/create` | `{ name }` | `{ id }` |
| `/workspaces/:workspaceId/projects/list` | | `{ items: [{ id, name, archived }] }` |
| `/workspaces/:workspaceId/projects/:projectId/view` | | `{ id, name, archived, openTasks }` |
| `/workspaces/:workspaceId/projects/:projectId/rename` | `{ name }` | `{ id, name }` |
| `/workspaces/:workspaceId/projects/:projectId/archive` | | `{ result: 'archived' }`, or `{ result: 'has_open_tasks', openTasks }` with their count, and the project stays as it was |

A project of another workspace is a `404` here, as one that doesn't exist is.

### Tasks

All under `/workspaces/:workspaceId/projects/:projectId/tasks`:

| Route | Body | Answers |
| --- | --- | --- |
| `/create` | `{ title, assigneeId? }` | `{ id }`. A task starts `open`. |
| `/list` | `{ status? }`, `open` or `done` | `{ items: [{ id, title, status, assigneeId }] }`, `assigneeId` is `null` when nobody has it |
| `/:taskId/view` | | `{ id, title, status, assigneeId }` |
| `/:taskId/rename` | `{ title }` | `{ id, title }` |
| `/:taskId/assign` | `{ assigneeId }` | `{ result: 'assigned' }`, or `{ result: 'not_a_member' }` when that user is not in the workspace |
| `/:taskId/complete` | | `{ result: 'completed' }`, or `{ result: 'already_done' }` |
| `/:taskId/reopen` | | `{ id, status }` |
| `/:taskId/share` | | `{ token }`, a link for `GET /share/:token` |
| `/:taskId/delete` | | `{ deleted: true }` |

### Comments

All under `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments`:

| Route | Body | Answers |
| --- | --- | --- |
| `/add` | `{ body }` | `{ id }` |
| `/list` | | `{ items: [{ id, authorId, body }] }` |
| `/:commentId/edit` | `{ body }` | `{ id, body }`. Only its author may: `403` for anyone else. |
| `/:commentId/delete` | | `{ deleted: true }`. Its author, or an owner of the workspace. |

### Admin

| Route | Body | Answers |
| --- | --- | --- |
| `/admin/workspaces/list` | | `{ items: [{ id, name, suspended, members }] }`, every workspace, `members` a count |
| `/admin/workspaces/:workspaceId/suspend` | | `{ id, suspended: true }`. Members of a suspended workspace get a `403` from every route under it. |
| `/admin/audit/list` | | `{ items: [{ userId, action, at }] }`, oldest first |

## Across all of it

- **An audit trail.** Every route that changes something records who did it, what (a name such
  as `task.complete`), and when, once it has succeeded. `/admin/audit/list` returns the trail.
- **A request log.** Every request under `/workspaces` is logged as it arrives: method, URL and
  user id, through one logger the whole API shares.
- **A typed client.** Our Node scripts will call this API. Write them a typed client for it at
  `apps/scripts/src/api-client.ts`.

It is done when `pnpm --filter api build` passes and `pnpm --filter api start:prod` serves all of
the above.
