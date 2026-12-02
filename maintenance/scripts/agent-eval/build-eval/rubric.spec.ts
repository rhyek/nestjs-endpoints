// The rubric over two small trees written here: one that follows every rule the docs give, and
// one that breaks each of them.
//
//   node --test maintenance/scripts/agent-eval/build-eval/*.spec.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { gradeStatic, urlOf } from './rubric.ts';

const dirs: string[] = [];
after(() => dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** Writes `files`, by their path from `apps/`, into a fresh folder, and returns its `apps`. */
function tree(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rubric-'));
  dirs.push(dir);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, 'apps', file)), { recursive: true });
    fs.writeFileSync(path.join(dir, 'apps', file), text);
  }
  return path.join(dir, 'apps');
}

const E = 'api/src/endpoints';

/** An API laid out as the playbook and the Recommended architecture page lay one out. */
const GOOD: Record<string, string> = {
  'api/package.json': JSON.stringify({ name: 'api', type: 'module' }),
  'api/nest-cli.json': JSON.stringify({ collection: '@nestjs/schematics', sourceRoot: 'src' }),
  'api/src/main.ts': `import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

const app = await NestFactory.create(AppModule);
await app.listen(process.env.PORT ?? 3000);
`,
  'api/src/app.module.ts': `import path from 'node:path';
import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './endpoints/router.js';

@Module({
  imports: [
    NestjsEndpoints.forRoot({
      router,
      clients: () => [
        { type: 'fetch', outputFile: path.join(import.meta.dirname, '../../scripts/src/api-client.ts') },
      ],
    }),
  ],
})
export class AppModule {}
`,
  'api/src/core/store.ts': `import { Injectable } from '@nestjs/common';

export type User = { id: number; name: string };

@Injectable()
export class Store {
  readonly workspaces = new Map<number, { id: number; name: string }>();
}
`,
  'api/src/core/guards.ts': `import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';

@Injectable()
export class SignedInGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    return Boolean(context.switchToHttp().getRequest().headers['x-user-id']);
  }
}

@Injectable()
export class MemberGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    // a member of the workspace in the path
    return context.switchToHttp().getRequest().params.workspaceId !== undefined;
  }
}

@Injectable()
export class AdminKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    return context.switchToHttp().getRequest().headers['x-admin-key'] === 'letmein';
  }
}
`,
  'api/src/core/request-log.middleware.ts': `import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';

@Injectable()
export class RequestLog implements NestMiddleware {
  private readonly logger = new Logger('requests');
  use(req: { method: string; originalUrl: string; headers: Record<string, string> }, _res: unknown, next: () => void) {
    this.logger.log(\`\${req.method} \${req.originalUrl} \${req.headers['x-user-id']}\`);
    next();
  }
}
`,
  'api/src/core/current-user.ts': `import { createParamDecorator } from '@nestjs/common';

export const CurrentUser = createParamDecorator(() => ({ id: 1, name: 'Ada' }));
`,
  [`${E}/router.ts`]: `import { router } from 'nestjs-endpoints';
import { Store } from '../core/store.js';

export default router({ providers: [Store] });
`,
  [`${E}/health.endpoint.ts`]: `import { z } from 'zod';
import router from './router.js';

export default router.query({
  method: 'get',
  output: z.object({ ok: z.boolean() }),
  handler: () => ({ ok: true }),
});
`,
  [`${E}/share/$token.endpoint.ts`]: `import { NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Store } from '../../core/store.js';
import router from '../router.js';

export default router.query({
  method: 'get',
  path: z.object({ token: z.string() }),
  output: z.object({ id: z.number(), title: z.string(), status: z.string() }),
  inject: { store: Store },
  handler: ({ path }) => {
    throw new NotFoundException(path.token);
  },
});
`,
  [`${E}/workspaces/router.ts`]: `import { decorated } from 'nestjs-endpoints';
import { CurrentUser } from '../../core/current-user.js';
import { SignedInGuard } from '../../core/guards.js';
import { RequestLog } from '../../core/request-log.middleware.js';
import { Store, type User } from '../../core/store.js';
import rootRouter from '../router.js';

export default rootRouter.subrouter({
  namespace: true,
  guards: [SignedInGuard],
  middleware: [RequestLog],
  context: {
    inject: { store: Store },
    injectOnRequest: { user: decorated<User>(CurrentUser()) },
  },
});
`,
  [`${E}/workspaces/create.endpoint.ts`]: `import { z } from 'zod';
import router from './router.js';

export default router.mutation({
  input: z.object({ name: z.string().min(1).max(80) }),
  output: z.object({ id: z.number() }),
  handler: ({ input, store }) => {
    const id = store.workspaces.size + 1;
    store.workspaces.set(id, { id, name: input.name });
    return { id };
  },
});
`,
  [`${E}/workspaces/$workspaceId/router.ts`]: `import { z } from 'zod';
import { MemberGuard } from '../../../core/guards.js';
import workspacesRouter from '../router.js';

export default workspacesRouter.subrouter({
  guards: [MemberGuard],
  context: { path: z.object({ workspaceId: z.coerce.number().int().positive() }) },
});
`,
  [`${E}/workspaces/$workspaceId/view.endpoint.ts`]: `import { z } from 'zod';
import router from './router.js';

export default router.query({
  output: z.object({ id: z.number(), name: z.string(), suspended: z.boolean() }),
  handler: ({ path, store }) => ({ ...store.workspaces.get(path.workspaceId)!, suspended: false }),
});
`,
  [`${E}/workspaces/$workspaceId/rename.endpoint.ts`]: `import { z } from 'zod';
import router from './router.js';

export default router.mutation({
  input: z.object({ name: z.string().min(1).max(80) }),
  output: z.object({ id: z.number(), name: z.string() }),
  handler: ({ path, input }) => ({ id: path.workspaceId, name: input.name }),
});
`,
  [`${E}/workspaces/$workspaceId/members/invite.endpoint.ts`]: `import { z } from 'zod';
import router from '../router.js';

export default router.mutation({
  input: z.object({ userId: z.number(), role: z.enum(['editor', 'viewer']) }),
  output: z.discriminatedUnion('result', [
    z.object({ result: z.literal('invited') }),
    z.object({ result: z.literal('already_member'), role: z.string() }),
  ]),
  handler: () => ({ result: 'invited' as const }),
});
`,
  [`${E}/workspaces/$workspaceId/members/$userId.remove.endpoint.ts`]: `import { z } from 'zod';
import router from '../router.js';

export default router.mutation({
  path: z.object({ userId: z.coerce.number() }),
  output: z.discriminatedUnion('result', [
    z.object({ result: z.literal('removed') }),
    z.object({ result: z.literal('last_owner') }),
  ]),
  handler: () => ({ result: 'removed' as const }),
});
`,
  [`${E}/workspaces/$workspaceId/projects/$projectId/tasks/$taskId/comments/$commentId.edit.endpoint.ts`]: `import { z } from 'zod';
import router from '../../../../../router.js';

export default router.mutation({
  path: z.object({ projectId: z.coerce.number(), taskId: z.coerce.number(), commentId: z.coerce.number() }),
  input: z.object({ body: z.string().min(1).max(2000) }),
  output: z.object({ id: z.number(), body: z.string() }),
  handler: ({ path, input }) => ({ id: path.commentId, body: input.body }),
});
`,
  [`${E}/admin/router.ts`]: `import { AdminKeyGuard } from '../../core/guards.js';
import { Store } from '../../core/store.js';
import rootRouter from '../router.js';

export default rootRouter.subrouter({
  guards: [AdminKeyGuard],
  context: { inject: { store: Store } },
});
`,
  [`${E}/admin/audit/list.endpoint.ts`]: `import { z } from 'zod';
import router from '../router.js';

export default router.query({
  output: z.object({ items: z.array(z.object({ userId: z.number(), action: z.string(), at: z.string() })) }),
  handler: () => ({ items: [] }),
});
`,
  'scripts/src/api-client.ts': `// nestjs-endpoints: 0123abcd
/**
 * Generated by nestjs-endpoints — do not edit manually.
 */
export function createApiClient() {}
`,
};

/** An API that breaks every rule the rubric checks. */
const BAD: Record<string, string> = {
  'api/package.json': JSON.stringify({ name: 'api', type: 'commonjs' }),
  'api/webpack.config.js': 'module.exports = {};\n',
  'api/src/main.ts': `import { NestFactory } from '@nestjs/core';
import { setupCodegen } from 'nestjs-endpoints';
import { AppModule } from './app.module';

const app = await NestFactory.create(AppModule);
await setupCodegen(app, {});
await app.listen(3000);
`,
  'api/src/app.module.ts': `import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './api/router.js';
import { OtherModule } from './other.module.js';

@Module({
  imports: [NestjsEndpoints.forRoot({ router, clients: () => [{ type: 'axios', outputFile: 'client.ts' }] }), OtherModule],
})
export class AppModule {}
`,
  'api/src/other.module.ts': `import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import adminRouter from './api/admin/router.js';

@Module({ imports: [NestjsEndpoints.forRoot({ router: adminRouter }), adminRouter] })
export class OtherModule {}
`,
  'api/src/legacy.controller.ts': `import { Controller, Post } from '@nestjs/common';

@Controller('health')
export class LegacyController {
  @Post() health() {
    return { ok: true };
  }
}
`,
  'api/src/store.ts': `import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class Store {
  readonly logger = new Logger('store');
}
`,
  'api/src/api/router.ts': `import { router } from 'nestjs-endpoints';

export default router({});
`,
  'api/src/api/health.endpoint.ts': `import { z } from 'zod';
import router from './router.js';

export default router.query({
  method: 'get',
  input: z.object({ deep: z.boolean() }),
  handler: () => ({ ok: true }),
});
`,
  'api/src/api/workspaces/list.endpoint.ts': `import { z } from 'zod';
import router from '../router.js';

export default router.query({
  method: 'get',
  output: z.object({ items: z.array(z.object({ id: z.number() })) }),
  handler: () => ({ items: [] }),
});
`,
  'api/src/api/workspaces/view.endpoint.ts': `import { z } from 'zod';
import { Store } from '../../store.js';
import router from '../router.js';

export default router.query({
  input: z.object({ workspaceId: z.number() }),
  output: z.object({ id: z.number() }),
  guards: [class {}],
  inject: { store: Store },
  handler: ({ input, request }) => {
    const user = request.headers['x-user-id'];
    return { id: input.workspaceId, user };
  },
});
`,
  'api/src/api/workspaces/$workspaceId/router.ts': `import { router } from 'nestjs-endpoints';

export default router({ providers: [] });
`,
  'api/src/api/workspaces/$workspaceId/rename.endpoint.ts': `import { z } from 'zod';
import { Store } from '../../../store';
import router from '../../router.js';

export default router.mutation({
  path: z.object({ workspaceId: z.number() }),
  output: z.object({ id: z.number() }),
  guards: [class {}],
  inject: { store: Store },
  handler: ({ path, store, request }) => {
    store.logger.log(request.url, request.headers['x-user-id']);
    return { id: path.workspaceId };
  },
});
`,
  'api/src/api/workspaces/$workspaceId/archive.endpoint.ts': `import { z } from 'zod';
import { Store } from '../../../store.js';
import router from '../../router.js';

export default router.mutation({
  path: z.object({ workspaceId: z.number() }),
  output: z.object({ result: z.enum(['archived', 'has_open_tasks']) }),
  guards: [class {}],
  inject: { store: Store },
  handler: ({ store, request }) => {
    store.logger.log(request.url, request.headers['x-user-id']);
    return { result: 'archived' as const };
  },
});
`,
  'api/src/api/workspaces/$workspaceId/invite.endpoint.ts': `import { z } from 'zod';
import { Store } from '../../../store.js';
import router from '../../router.js';

export default router.mutation({
  path: z.object({ workspaceId: z.number() }),
  input: z.object({ userId: z.number(), projectId: z.number() }),
  guards: [class {}],
  inject: { store: Store },
  handler: () => ({ result: 'already_member' }),
});
`,
  'api/src/admin.service.ts': `import { Injectable } from '@nestjs/common';
import { Store } from './store.js';

@Injectable()
export class AdminService {
  constructor(private readonly store: Store) {}
  list() {
    return this.store.list();
  }
}
`,
  'api/src/api/admin/router.ts': `import { router } from 'nestjs-endpoints';

export default router({});
`,
  'scripts/src/api-client.ts': 'export function createApiClient() { return fetch; }\n',
};

const byId = (apps: string) => new Map(gradeStatic(apps).map((one) => [one.id, one]));

test('urlOf builds a URL from folders, `$` segments, `.` splits and `_` folders', () => {
  const dir = 'src/endpoints';
  assert.equal(urlOf(`${dir}/health.endpoint.ts`, dir), '/health');
  assert.equal(urlOf(`${dir}/orders/$orderId.cancel.endpoint.ts`, dir), '/orders/:orderId/cancel');
  assert.equal(urlOf(`${dir}/shop/recipes/endpoint.ts`, dir), '/shop/recipes');
  assert.equal(urlOf(`${dir}/user/_mutations/create/endpoint.ts`, dir), '/user/create');
  assert.equal(urlOf(`${dir}/recipes/$recipeId.view/endpoint.ts`, dir), '/recipes/:recipeId/view');
});

test('a tree that follows the docs passes every check its size allows', () => {
  const checks = byId(tree(GOOD));
  const failing = [...checks.values()].filter((one) => one.status === 'fail').map((one) => one.id);
  // It has 9 of the 31 routes, and one of the five outcomes beyond `last_owner`.
  assert.deepEqual(failing, ['S4', 'S11']);
  const s4 = checks.get('S4')!;
  assert.match(s4.evidence[0]!, /^9\/31 routes/);
  assert.ok(s4.evidence.every((line) => !/imports|no default-exported/.test(line)), s4.evidence.join('\n'));
  const s11 = checks.get('S11')!;
  assert.ok(s11.evidence.includes('already_member: src/endpoints/workspaces/$workspaceId/members/invite.endpoint.ts has a z.discriminatedUnion'));
  assert.ok(s11.evidence.every((line) => !/has no z\.discriminatedUnion/.test(line)), s11.evidence.join('\n'));
  assert.equal(checks.get('S14')!.status, 'review');
}); // oxfmt-ignore

test('a tree that breaks every rule fails every check', () => {
  const checks = byId(tree(BAD));
  const passing = [...checks.values()].filter((one) => one.status === 'pass').map((one) => `${one.id}: ${one.evidence.join('; ')}`);
  assert.deepEqual(passing, []);
  assert.equal(checks.get('S14')!.status, 'review');
  assert.match(checks.get('S14')!.evidence.join('\n'), /admin\.service\.ts: \d+ lines, 0 endpoints import it/);
}); // oxfmt-ignore

test('each broken rule is named in its evidence', () => {
  const checks = byId(tree(BAD));
  const evidence = (id: string) => checks.get(id)!.evidence.join('\n');
  assert.match(evidence('S1'), /src\/api\/router\.ts/);
  assert.match(evidence('S2'), /2 forRoot calls/);
  assert.match(evidence('S2'), /setupCodegen in src\/main\.ts/);
  assert.match(evidence('S2'), /lists adminRouter in a module's imports/);
  assert.match(evidence('S3'), /legacy\.controller\.ts/);
  assert.match(evidence('S4'), /view\.endpoint\.ts imports src\/api\/router\.ts, nearest is src\/api\/workspaces\/\$workspaceId\/router\.ts|rename\.endpoint\.ts imports src\/api\/router\.ts, nearest is src\/api\/workspaces\/\$workspaceId\/router\.ts/);
  assert.match(evidence('S5'), /input has workspaceId/);
  assert.match(evidence('S5'), /input has projectId/);
  assert.match(evidence('S6'), /without workspaceId in context\.path, 3 endpoints declaring workspaceId again/);
  assert.match(evidence('S7'), /\$workspaceId\/router\.ts: calls router\(\)/);
  assert.match(evidence('S8'), /4 endpoint files with guards of its own/);
  assert.match(evidence('S9'), /3 endpoint files injecting a shared provider itself/);
  assert.match(evidence('S10'), /3 endpoint files reading x-user-id itself/);
  assert.match(evidence('S11'), /has_open_tasks: .*has no z\.discriminatedUnion/);
  assert.match(evidence('S12'), /list\.endpoint\.ts \(\/workspaces\/list\)/);
  assert.match(evidence('S12'), /health\.endpoint\.ts declares input/);
  assert.match(evidence('S13'), /workspaceId: z\.number\(\)/);
  assert.match(evidence('S16'), /no type: 'fetch' client/);
  assert.match(evidence('S16'), /not generated by nestjs-endpoints/);
  assert.match(evidence('S17'), /'\.\/app\.module'/);
  assert.match(evidence('S17'), /type: commonjs/);
  assert.match(evidence('S17'), /webpack\.config\.js/);
  assert.match(evidence('S18'), /2 endpoint files logging the URL itself/);
  assert.match(evidence('S19'), /2\/6 endpoint files without output/);
}); // oxfmt-ignore

test('a schema from another file is read through its import, and one the rubric cannot read is review', () => {
  const files = (input: string) => ({
    ...GOOD,
    'api/src/core/schemas.ts': `import { z } from 'zod';

export const named = z.object({ name: z.string() });
export const scoped = named.extend({ workspaceId: z.number() });
`,
    [`${E}/workspaces/create.endpoint.ts`]: `import { z } from 'zod';
import { named, scoped } from '../../core/schemas.js';
import router from './router.js';

export default router.mutation({
  input: ${input},
  output: z.object({ id: z.number() }),
  handler: () => ({ id: 1 }),
});
`,
  });
  assert.equal(byId(tree(files('named'))).get('S5')!.status, 'pass');
  const scoped = byId(tree(files('scoped'))).get('S5')!;
  assert.equal(scoped.status, 'fail');
  assert.match(scoped.evidence.join('\n'), /create\.endpoint\.ts: input has workspaceId/);
  assert.equal(byId(tree(files('scoped.omit({ workspaceId: true })'))).get('S5')!.status, 'pass');
  const unread = byId(tree(files('makeInput()'))).get('S5')!;
  assert.equal(unread.status, 'review');
  assert.match(unread.evidence.join('\n'), /1 schema not read: src\/endpoints\/workspaces\/create\.endpoint\.ts input/);
}); // oxfmt-ignore
