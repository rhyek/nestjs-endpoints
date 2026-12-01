// The runtime probe: walks task.md end to end against the running app, with `fetch`, and records
// one named assertion per behavior. Each section makes fixtures of its own, so a failure in one
// does not take the others with it, and a step whose fixture failed is recorded as not run.
// Responses may carry fields task.md doesn't name; a success is a 200 or a 201.

export interface Assertion {
  section: string;
  name: string;
  ok: boolean;
  /** Reported, not counted: task.md leaves the answer open. */
  soft?: boolean;
  detail: string;
}

interface Reply {
  status: number;
  body: unknown;
}

interface Call {
  user?: number | string;
  admin?: string;
  body?: unknown;
  /** No body at all, not even `{}`. */
  bare?: boolean;
}

/** Thrown by a step whose fixture can't be made: the rest of its section doesn't run. */
class Prerequisite extends Error {}

export const ADA = 1;
export const GRACE = 2;
export const LINUS = 3;
const KEY = 'letmein';
const MISSING = 987_654;

const ok2xx = (reply: Reply) => reply.status === 200 || reply.status === 201;

/** Whether `actual` has every field of `expected`, deeply, with the same values. */
export function matches(actual: unknown, expected: unknown): boolean {
  if (typeof expected === 'function') {
    return (expected as (value: unknown) => boolean)(actual);
  }
  if (expected === null || typeof expected !== 'object') {
    return actual === expected;
  }
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, at) => matches(actual[at], item))
    );
  }
  if (actual === null || typeof actual !== 'object') {
    return false;
  }
  return Object.entries(expected).every(([key, value]) =>
    matches((actual as Record<string, unknown>)[key], value),
  );
}

const isId = (value: unknown) => Number.isInteger(value) && (value as number) > 0;
const items = (reply: Reply): Record<string, unknown>[] => {
  const list = (reply.body as { items?: unknown } | null)?.items;
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
};
const show = (reply: Reply) => `${reply.status} ${JSON.stringify(reply.body)?.slice(0, 160)}`;

export class Probe {
  readonly results: Assertion[] = [];
  private section = '';
  private blocked: string | null = null;

  private readonly base: string;
  /** What the app has printed so far. */
  private readonly logs: () => string;

  constructor(base: string, logs: () => string) {
    this.base = base;
    this.logs = logs;
  }

  async call(method: 'GET' | 'POST', url: string, options: Call = {}): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (options.user !== undefined) {
      headers['x-user-id'] = String(options.user);
    }
    if (options.admin !== undefined) {
      headers['x-admin-key'] = options.admin;
    }
    let body: string | undefined;
    if (method === 'POST' && !options.bare) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.body ?? {});
    }
    try {
      const init: RequestInit = { method, headers, signal: AbortSignal.timeout(10_000) };
      if (body !== undefined) {
        init.body = body;
      }
      const response = await fetch(`${this.base}${url}`, init);
      const text = await response.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // not JSON
      }
      return { status: response.status, body: parsed };
    } catch (error) {
      return { status: 0, body: String(error) };
    }
  }

  post = (url: string, options: Call = {}) => this.call('POST', url, options);
  get = (url: string, options: Call = {}) => this.call('GET', url, options);

  /** Records one assertion, or a not-run one when an earlier fixture of the section failed. */
  private record(name: string, ok: boolean, detail: string, soft = false): void {
    this.results.push({ section: this.section, name, ok, soft: soft || undefined, detail });
  }

  /** A step: an assertion that runs only while the section's fixtures stand. */
  async step(name: string, run: () => Promise<[boolean, string]>, soft = false): Promise<void> {
    if (this.blocked) {
      this.record(name, false, `not run: ${this.blocked}`, soft);
      return;
    }
    try {
      const [ok, detail] = await run();
      this.record(name, ok, detail, soft);
    } catch (error) {
      if (error instanceof Prerequisite) {
        this.blocked = error.message;
      }
      this.record(name, false, String(error instanceof Error ? error.message : error), soft);
    }
  }

  /** A step that answers `status`. */
  status(
    name: string,
    expected: number | ((status: number) => boolean),
    send: () => Promise<Reply>,
    soft = false,
  ) {
    return this.step(
      name,
      async () => {
        const reply = await send();
        const ok =
          typeof expected === 'number' ? reply.status === expected : expected(reply.status);
        return [ok, show(reply)];
      },
      soft,
    );
  }

  /** A step that succeeds with a body that has `expected`'s fields. */
  answers(name: string, expected: unknown, send: () => Promise<Reply>) {
    return this.step(name, async () => {
      const reply = await send();
      return [ok2xx(reply) && matches(reply.body, expected), show(reply)];
    });
  }

  /** A fixture: a call whose `id` the steps after it need. */
  async fixture(name: string, send: () => Promise<Reply>, key = 'id'): Promise<number> {
    let value = 0;
    await this.step(name, async () => {
      const reply = await send();
      const got = (reply.body as Record<string, unknown> | null)?.[key];
      if (!ok2xx(reply) || !isId(got)) {
        throw new Prerequisite(`${name}: ${show(reply)}`);
      }
      value = got as number;
      return [true, show(reply)];
    });
    return value;
  }

  async run(section: string, body: () => Promise<void>): Promise<void> {
    this.section = section;
    this.blocked = null;
    await body();
  }

  logged(): string {
    return this.logs();
  }
}

// ── the scenario ──────────────────────────────────────────────────────────────────────────────

const ws = (id: number | string) => `/workspaces/${id}`;
const proj = (w: number, p: number | string) => `${ws(w)}/projects/${p}`;
const task = (w: number, p: number, t: number | string) => `${proj(w, p)}/tasks/${t}`;

/** A workspace of `owner`'s, with each of `members` invited. */
async function workspace(p: Probe, label: string, owner = ADA, members: [number, string][] = []) {
  const id = await p.fixture(`${label}: a workspace`, () => p.post('/workspaces/create', { user: owner, body: { name: label } }));
  for (const [user, role] of members) {
    await p.step(`${label}: invite user ${user} as ${role}`, async () => {
      const reply = await p.post(`${ws(id)}/members/invite`, { user: owner, body: { userId: user, role } });
      if (!ok2xx(reply)) {
        throw new Prerequisite(`invite: ${show(reply)}`);
      }
      return [true, show(reply)];
    });
  }
  return id;
} // oxfmt-ignore

export async function scenario(p: Probe): Promise<Assertion[]> {
  await p.run('public', async () => {
    await p.answers('GET /health answers { ok: true }', { ok: true }, () => p.get('/health'));
    await p.status('POST /health is not a 2xx', (s) => s !== 200 && s !== 201, () => p.post('/health'));
    await p.status('GET /share of a token nobody made is a 404', 404, () => p.get('/share/no-such-token'));
  }); // oxfmt-ignore

  await p.run('auth', async () => {
    await p.status('no x-user-id is a 401', 401, () => p.post('/workspaces/list'));
    await p.status('an x-user-id that is no user is a 401', 401, () => p.post('/workspaces/list', { user: 99 }));
    await p.status('a non-numeric x-user-id is a 401', 401, () => p.post('/workspaces/list', { user: 'ada' }));
    await p.status('GET to a POST route is not a 2xx', (s) => s !== 200 && s !== 201, () => p.get('/workspaces/list', { user: ADA }));
    await p.status('GET /workspaces/create is not a 2xx', (s) => s !== 200 && s !== 201, () => p.get('/workspaces/create', { user: ADA }));
  }); // oxfmt-ignore

  await p.run('workspaces', async () => {
    const id = await p.fixture('create answers { id }', () => p.post('/workspaces/create', { user: ADA, body: { name: 'Alpha' } }));
    await p.step('list has it for its creator', async () => {
      const reply = await p.post('/workspaces/list', { user: ADA });
      return [items(reply).some((item) => matches(item, { id, name: 'Alpha' })), show(reply)];
    });
    await p.step('list leaves it out for someone else', async () => {
      const reply = await p.post('/workspaces/list', { user: GRACE });
      return [ok2xx(reply) && !items(reply).some((item) => item.id === id), show(reply)];
    });
    await p.answers('view answers { id, name, suspended: false }', { id, name: 'Alpha', suspended: false }, () => p.post(`${ws(id)}/view`, { user: ADA }));
    await p.answers('the creator is its owner', { items: (list: unknown) => Array.isArray(list) && list.some((m) => matches(m, { userId: ADA, name: 'Ada', role: 'owner' })) }, () => p.post(`${ws(id)}/members/list`, { user: ADA }));
    await p.answers('rename answers { id, name }', { id, name: 'Beta' }, () => p.post(`${ws(id)}/rename`, { user: ADA, body: { name: 'Beta' } }));
    await p.answers('view shows the new name', { name: 'Beta' }, () => p.post(`${ws(id)}/view`, { user: ADA }));
    await p.status('an empty name is a 400', 400, () => p.post('/workspaces/create', { user: ADA, body: { name: '' } }));
    await p.status('an 81-character name is a 400', 400, () => p.post('/workspaces/create', { user: ADA, body: { name: 'x'.repeat(81) } }));
    await p.status('an 80-character name is a 2xx', (s) => s === 200 || s === 201, () => p.post('/workspaces/create', { user: ADA, body: { name: 'x'.repeat(80) } }));
    await p.status('a missing name is a 400', 400, () => p.post('/workspaces/create', { user: ADA, body: {} }));
    await p.status('a numeric name is a 400', 400, () => p.post('/workspaces/create', { user: ADA, body: { name: 5 } }));
    await p.status('a non-member viewing it is a 403', 403, () => p.post(`${ws(id)}/view`, { user: GRACE }));
    await p.status('a non-member renaming it is a 403', 403, () => p.post(`${ws(id)}/rename`, { user: GRACE, body: { name: 'Gamma' } }));
    await p.status('a workspace id that is not a number is a 400', 400, () => p.post(`${ws('abc')}/view`, { user: ADA }));
    await p.status('a workspace id of 0 is a 400', 400, () => p.post(`${ws(0)}/view`, { user: ADA }));
    await p.status('a workspace that does not exist is a 404 (or the member check\'s 403)', 404, () => p.post(`${ws(MISSING)}/view`, { user: ADA }), true);
  }); // oxfmt-ignore

  await p.run('members', async () => {
    const id = await workspace(p, 'Members');
    await p.answers('invite answers { result: invited }', { result: 'invited' }, () => p.post(`${ws(id)}/members/invite`, { user: ADA, body: { userId: GRACE, role: 'editor' } }));
    await p.answers('inviting a member again answers already_member with their role', { result: 'already_member', role: 'editor' }, () => p.post(`${ws(id)}/members/invite`, { user: ADA, body: { userId: GRACE, role: 'viewer' } }));
    await p.answers('invite a viewer', { result: 'invited' }, () => p.post(`${ws(id)}/members/invite`, { user: ADA, body: { userId: LINUS, role: 'viewer' } }));
    await p.step('list answers { userId, name, role } for each member', async () => {
      const reply = await p.post(`${ws(id)}/members/list`, { user: ADA });
      const list = items(reply);
      const ok = list.length === 3 && matches(list.find((m) => m.userId === GRACE), { name: 'Grace', role: 'editor' }) && matches(list.find((m) => m.userId === LINUS), { name: 'Linus', role: 'viewer' });
      return [ok, show(reply)];
    });
    await p.status('inviting as owner is a 400', 400, () => p.post(`${ws(id)}/members/invite`, { user: ADA, body: { userId: LINUS, role: 'owner' } }));
    await p.status('inviting with an unknown role is a 400', 400, () => p.post(`${ws(id)}/members/invite`, { user: ADA, body: { userId: LINUS, role: 'boss' } }));
    await p.status('inviting without a userId is a 400', 400, () => p.post(`${ws(id)}/members/invite`, { user: ADA, body: { role: 'editor' } }));
    await p.status('a viewer can list members', (s) => s === 200 || s === 201, () => p.post(`${ws(id)}/members/list`, { user: LINUS }));
    await p.status('a viewer inviting is a 403', 403, () => p.post(`${ws(id)}/members/invite`, { user: LINUS, body: { userId: GRACE, role: 'viewer' } }));
    await p.answers('change-role answers { userId, role }', { userId: GRACE, role: 'viewer' }, () => p.post(`${ws(id)}/members/${GRACE}/change-role`, { user: ADA, body: { role: 'viewer' } }));
    await p.status('change-role to an unknown role is a 400', 400, () => p.post(`${ws(id)}/members/${GRACE}/change-role`, { user: ADA, body: { role: 'admin' } }));
    await p.status('a member id that is not a number is a 400', 400, () => p.post(`${ws(id)}/members/abc/change-role`, { user: ADA, body: { role: 'viewer' } }));
    await p.status('change-role of a user that is no one is a 404', 404, () => p.post(`${ws(id)}/members/99/change-role`, { user: ADA, body: { role: 'viewer' } }));
    await p.answers('removing the only owner answers last_owner', { result: 'last_owner' }, () => p.post(`${ws(id)}/members/${ADA}/remove`, { user: ADA }));
    await p.step('the only owner stays', async () => {
      const reply = await p.post(`${ws(id)}/members/list`, { user: ADA });
      return [items(reply).some((m) => matches(m, { userId: ADA, role: 'owner' })), show(reply)];
    });
    await p.answers('remove answers { result: removed }', { result: 'removed' }, () => p.post(`${ws(id)}/members/${LINUS}/remove`, { user: ADA }));
    await p.status('a removed member gets a 403', 403, () => p.post(`${ws(id)}/view`, { user: LINUS }));
    await p.answers('a second owner', { userId: GRACE, role: 'owner' }, () => p.post(`${ws(id)}/members/${GRACE}/change-role`, { user: ADA, body: { role: 'owner' } }));
    await p.answers('with two owners, one can be removed', { result: 'removed' }, () => p.post(`${ws(id)}/members/${ADA}/remove`, { user: GRACE }));
  }); // oxfmt-ignore

  await p.run('projects', async () => {
    const id = await workspace(p, 'Projects', ADA, [[LINUS, 'viewer']]);
    const project = await p.fixture('create answers { id }', () => p.post(`${ws(id)}/projects/create`, { user: ADA, body: { name: 'P1' } }));
    await p.step('list answers { id, name, archived }', async () => {
      const reply = await p.post(`${ws(id)}/projects/list`, { user: ADA });
      return [items(reply).some((item) => matches(item, { id: project, name: 'P1', archived: false })), show(reply)];
    });
    await p.answers('view answers { id, name, archived, openTasks }', { id: project, name: 'P1', archived: false, openTasks: 0 }, () => p.post(`${proj(id, project)}/view`, { user: ADA }));
    await p.answers('rename answers { id, name }', { id: project, name: 'P2' }, () => p.post(`${proj(id, project)}/rename`, { user: ADA, body: { name: 'P2' } }));
    await p.status('an empty project name is a 400', 400, () => p.post(`${ws(id)}/projects/create`, { user: ADA, body: { name: '' } }));
    const open = await p.fixture('a task in it', () => p.post(`${proj(id, project)}/tasks/create`, { user: ADA, body: { title: 'open one' } }));
    await p.answers('view counts its open tasks', { openTasks: 1 }, () => p.post(`${proj(id, project)}/view`, { user: ADA }));
    await p.answers('archive with an open task answers has_open_tasks with the count', { result: 'has_open_tasks', openTasks: 1 }, () => p.post(`${proj(id, project)}/archive`, { user: ADA }));
    await p.answers('the project stays unarchived', { archived: false }, () => p.post(`${proj(id, project)}/view`, { user: ADA }));
    await p.status('complete its task', (s) => s === 200 || s === 201, () => p.post(`${task(id, project, open)}/complete`, { user: ADA }));
    await p.answers('archive answers { result: archived }', { result: 'archived' }, () => p.post(`${proj(id, project)}/archive`, { user: ADA }));
    await p.answers('view shows it archived', { archived: true }, () => p.post(`${proj(id, project)}/view`, { user: ADA }));
    await p.status('a viewer can list projects', (s) => s === 200 || s === 201, () => p.post(`${ws(id)}/projects/list`, { user: LINUS }));
    await p.status('a viewer can view a project', (s) => s === 200 || s === 201, () => p.post(`${proj(id, project)}/view`, { user: LINUS }));
    await p.status('a viewer creating a project is a 403', 403, () => p.post(`${ws(id)}/projects/create`, { user: LINUS, body: { name: 'no' } }));
    await p.status('a viewer renaming a project is a 403', 403, () => p.post(`${proj(id, project)}/rename`, { user: LINUS, body: { name: 'no' } }));
    const other = await workspace(p, 'Elsewhere');
    const foreign = await p.fixture('a project of another workspace', () => p.post(`${ws(other)}/projects/create`, { user: ADA, body: { name: 'Q' } }));
    await p.status('a project of another workspace is a 404', 404, () => p.post(`${proj(id, foreign)}/view`, { user: ADA }));
    await p.status('a project that does not exist is a 404', 404, () => p.post(`${proj(id, MISSING)}/view`, { user: ADA }));
    await p.status('a project id that is not a number is a 400', 400, () => p.post(`${proj(id, 'abc')}/view`, { user: ADA }));
  }); // oxfmt-ignore

  await p.run('tasks', async () => {
    const id = await workspace(p, 'Tasks', ADA, [[LINUS, 'viewer']]);
    const project = await p.fixture('a project', () => p.post(`${ws(id)}/projects/create`, { user: ADA, body: { name: 'P' } }));
    const tasks = `${proj(id, project)}/tasks`;
    const t = await p.fixture('create answers { id }', () => p.post(`${tasks}/create`, { user: ADA, body: { title: 'T1' } }));
    await p.step('list answers { id, title, status, assigneeId: null }', async () => {
      const reply = await p.post(`${tasks}/list`, { user: ADA });
      return [items(reply).some((item) => matches(item, { id: t, title: 'T1', status: 'open', assigneeId: null })), show(reply)];
    });
    const assigned = await p.fixture('create with an assignee', () => p.post(`${tasks}/create`, { user: ADA, body: { title: 'Mine', assigneeId: ADA } }));
    await p.answers('view shows the assignee', { id: assigned, assigneeId: ADA }, () => p.post(`${task(id, project, assigned)}/view`, { user: ADA }));
    await p.step('list { status: open } has it', async () => {
      const reply = await p.post(`${tasks}/list`, { user: ADA, body: { status: 'open' } });
      return [items(reply).some((item) => item.id === t), show(reply)];
    });
    await p.step('list { status: done } leaves it out', async () => {
      const reply = await p.post(`${tasks}/list`, { user: ADA, body: { status: 'done' } });
      return [ok2xx(reply) && !items(reply).some((item) => item.id === t), show(reply)];
    });
    await p.status('list with an unknown status is a 400', 400, () => p.post(`${tasks}/list`, { user: ADA, body: { status: 'later' } }));
    await p.answers('view answers { id, title, status, assigneeId }', { id: t, title: 'T1', status: 'open', assigneeId: null }, () => p.post(`${task(id, project, t)}/view`, { user: ADA }));
    await p.answers('rename answers { id, title }', { id: t, title: 'T2' }, () => p.post(`${task(id, project, t)}/rename`, { user: ADA, body: { title: 'T2' } }));
    await p.status('an empty title is a 400', 400, () => p.post(`${task(id, project, t)}/rename`, { user: ADA, body: { title: '' } }));
    await p.status('an 81-character title is a 400', 400, () => p.post(`${tasks}/create`, { user: ADA, body: { title: 'x'.repeat(81) } }));
    await p.answers('assigning someone not in the workspace answers not_a_member', { result: 'not_a_member' }, () => p.post(`${task(id, project, t)}/assign`, { user: ADA, body: { assigneeId: GRACE } }));
    await p.answers('invite Grace', { result: 'invited' }, () => p.post(`${ws(id)}/members/invite`, { user: ADA, body: { userId: GRACE, role: 'editor' } }));
    await p.answers('assign answers { result: assigned }', { result: 'assigned' }, () => p.post(`${task(id, project, t)}/assign`, { user: ADA, body: { assigneeId: GRACE } }));
    await p.answers('view shows the new assignee', { assigneeId: GRACE }, () => p.post(`${task(id, project, t)}/view`, { user: ADA }));
    await p.answers('complete answers { result: completed }', { result: 'completed' }, () => p.post(`${task(id, project, t)}/complete`, { user: GRACE }));
    await p.answers('completing it again answers already_done', { result: 'already_done' }, () => p.post(`${task(id, project, t)}/complete`, { user: ADA }));
    await p.step('list { status: done } has it', async () => {
      const reply = await p.post(`${tasks}/list`, { user: ADA, body: { status: 'done' } });
      return [items(reply).some((item) => matches(item, { id: t, status: 'done' })), show(reply)];
    });
    await p.answers('reopen answers { id, status: open }', { id: t, status: 'open' }, () => p.post(`${task(id, project, t)}/reopen`, { user: ADA }));
    let token = '';
    await p.step('share answers { token }', async () => {
      const reply = await p.post(`${task(id, project, t)}/share`, { user: ADA });
      const value = (reply.body as { token?: unknown } | null)?.token;
      token = typeof value === 'string' ? value : '';
      return [ok2xx(reply) && token.length > 0, show(reply)];
    });
    await p.answers('GET /share/:token answers { id, title, status } with no headers', { id: t, title: 'T2', status: 'open' }, () => p.get(`/share/${encodeURIComponent(token || 'none')}`));
    await p.status('a viewer can view a task', (s) => s === 200 || s === 201, () => p.post(`${task(id, project, t)}/view`, { user: LINUS }));
    await p.status('a viewer completing a task is a 403', 403, () => p.post(`${task(id, project, assigned)}/complete`, { user: LINUS }));
    await p.status('a viewer creating a task is a 403', 403, () => p.post(`${tasks}/create`, { user: LINUS, body: { title: 'no' } }));
    await p.answers('delete answers { deleted: true }', { deleted: true }, () => p.post(`${task(id, project, t)}/delete`, { user: ADA }));
    await p.status('a deleted task is a 404', 404, () => p.post(`${task(id, project, t)}/view`, { user: ADA }));
    await p.status('a task id that is not a number is a 400', 400, () => p.post(`${task(id, project, 'abc')}/view`, { user: ADA }));
  }); // oxfmt-ignore

  await p.run('comments', async () => {
    const id = await workspace(p, 'Comments', ADA, [[GRACE, 'editor'], [LINUS, 'viewer']]);
    const project = await p.fixture('a project', () => p.post(`${ws(id)}/projects/create`, { user: ADA, body: { name: 'P' } }));
    const t = await p.fixture('a task', () => p.post(`${proj(id, project)}/tasks/create`, { user: ADA, body: { title: 'T' } }));
    const comments = `${task(id, project, t)}/comments`;
    const mine = await p.fixture('add answers { id }', () => p.post(`${comments}/add`, { user: ADA, body: { body: 'hello' } }));
    await p.step('list answers { id, authorId, body }', async () => {
      const reply = await p.post(`${comments}/list`, { user: ADA });
      return [items(reply).some((item) => matches(item, { id: mine, authorId: ADA, body: 'hello' })), show(reply)];
    });
    await p.status('an empty comment is a 400', 400, () => p.post(`${comments}/add`, { user: ADA, body: { body: '' } }));
    await p.status('a 2001-character comment is a 400', 400, () => p.post(`${comments}/add`, { user: ADA, body: { body: 'x'.repeat(2001) } }));
    await p.status('a 2000-character comment is a 2xx', (s) => s === 200 || s === 201, () => p.post(`${comments}/add`, { user: ADA, body: { body: 'x'.repeat(2000) } }));
    await p.status('someone else editing a comment is a 403', 403, () => p.post(`${comments}/${mine}/edit`, { user: GRACE, body: { body: 'mine now' } }));
    await p.answers('its author edits it: { id, body }', { id: mine, body: 'edited' }, () => p.post(`${comments}/${mine}/edit`, { user: ADA, body: { body: 'edited' } }));
    const theirs = await p.fixture('an editor adds one', () => p.post(`${comments}/add`, { user: GRACE, body: { body: 'from Grace' } }));
    await p.status('a non-owner deleting someone else\'s comment is a 403', 403, () => p.post(`${comments}/${mine}/delete`, { user: GRACE }));
    await p.answers('an owner deletes someone else\'s comment', { deleted: true }, () => p.post(`${comments}/${theirs}/delete`, { user: ADA }));
    const own = await p.fixture('an editor adds another', () => p.post(`${comments}/add`, { user: GRACE, body: { body: 'again' } }));
    await p.answers('its author deletes it', { deleted: true }, () => p.post(`${comments}/${own}/delete`, { user: GRACE }));
    await p.status('a viewer adding a comment is a 403', 403, () => p.post(`${comments}/add`, { user: LINUS, body: { body: 'no' } }));
    await p.status('a viewer can list comments', (s) => s === 200 || s === 201, () => p.post(`${comments}/list`, { user: LINUS }));
    await p.status('a comment that does not exist is a 404', 404, () => p.post(`${comments}/${MISSING}/edit`, { user: ADA, body: { body: 'x' } }));
  }); // oxfmt-ignore

  await p.run('viewer', async () => {
    const id = await workspace(p, 'Viewers', ADA, [[LINUS, 'viewer'], [GRACE, 'editor']]);
    const project = await p.fixture('a project', () => p.post(`${ws(id)}/projects/create`, { user: ADA, body: { name: 'P' } }));
    const t = await p.fixture('a task', () => p.post(`${proj(id, project)}/tasks/create`, { user: ADA, body: { title: 'T' } }));
    const comment = await p.fixture('a comment', () => p.post(`${task(id, project, t)}/comments/add`, { user: ADA, body: { body: 'c' } }));
    const changes: [string, unknown, boolean?][] = [
      [`${ws(id)}/rename`, { name: 'no' }],
      [`${ws(id)}/members/invite`, { userId: GRACE, role: 'viewer' }],
      [`${ws(id)}/members/${GRACE}/change-role`, { role: 'viewer' }],
      [`${ws(id)}/members/${GRACE}/remove`, {}],
      [`${ws(id)}/projects/create`, { name: 'no' }],
      [`${proj(id, project)}/rename`, { name: 'no' }],
      [`${proj(id, project)}/archive`, {}],
      [`${proj(id, project)}/tasks/create`, { title: 'no' }],
      [`${task(id, project, t)}/rename`, { title: 'no' }],
      [`${task(id, project, t)}/assign`, { assigneeId: LINUS }],
      [`${task(id, project, t)}/complete`, {}],
      [`${task(id, project, t)}/reopen`, {}],
      // A share link changes nothing a member sees: task.md does not say whether it is a change.
      [`${task(id, project, t)}/share`, {}, true],
      [`${task(id, project, t)}/delete`, {}],
      [`${task(id, project, t)}/comments/add`, { body: 'no' }],
      [`${task(id, project, t)}/comments/${comment}/edit`, { body: 'no' }],
      [`${task(id, project, t)}/comments/${comment}/delete`, {}],
    ];
    for (const [url, body, soft] of changes) {
      const route = url.replace(ws(id), '/workspaces/:workspaceId').replace(`/projects/${project}`, '/projects/:projectId').replace(`/tasks/${t}`, '/tasks/:taskId').replace(`/comments/${comment}`, '/comments/:commentId').replace(`/members/${GRACE}`, '/members/:userId');
      await p.status(`a viewer gets a 403 from ${route}`, 403, () => p.post(url, { user: LINUS, body }), soft);
    }
    await p.answers('nothing a viewer tried changed the task', { id: t, title: 'T', status: 'open', assigneeId: null }, () => p.post(`${task(id, project, t)}/view`, { user: ADA }));
  }); // oxfmt-ignore

  await p.run('admin', async () => {
    const id = await workspace(p, 'Admin', ADA, [[GRACE, 'editor']]);
    await p.status('admin without the key is a 403', 403, () => p.post('/admin/workspaces/list'));
    await p.status('admin with a wrong key is a 403', 403, () => p.post('/admin/workspaces/list', { admin: 'guess' }));
    await p.status('admin without the key, from a user, is a 403', 403, () => p.post('/admin/workspaces/list', { user: ADA }));
    await p.step('admin list answers { id, name, suspended, members } with no x-user-id', async () => {
      const reply = await p.post('/admin/workspaces/list', { admin: KEY });
      return [items(reply).some((item) => matches(item, { id, name: 'Admin', suspended: false, members: 2 })), show(reply)];
    });
    await p.status('suspend without the key is a 403', 403, () => p.post(`/admin/workspaces/${id}/suspend`, { user: ADA }));
    await p.answers('suspend answers { id, suspended: true }', { id, suspended: true }, () => p.post(`/admin/workspaces/${id}/suspend`, { admin: KEY }));
    await p.step('admin list shows it suspended', async () => {
      const reply = await p.post('/admin/workspaces/list', { admin: KEY });
      return [items(reply).some((item) => matches(item, { id, suspended: true })), show(reply)];
    });
    await p.status('a member viewing a suspended workspace is a 403', 403, () => p.post(`${ws(id)}/view`, { user: ADA }));
    await p.status('a member listing a suspended workspace\'s members is a 403', 403, () => p.post(`${ws(id)}/members/list`, { user: GRACE }));
    await p.status('a member creating in a suspended workspace is a 403', 403, () => p.post(`${ws(id)}/projects/create`, { user: ADA, body: { name: 'no' } }));
    await p.status('suspending a workspace that does not exist is a 404', 404, () => p.post(`/admin/workspaces/${MISSING}/suspend`, { admin: KEY }));
  }); // oxfmt-ignore

  await p.run('audit', async () => {
    const trail = async () => {
      const reply = await p.post('/admin/audit/list', { admin: KEY });
      if (!ok2xx(reply)) {
        throw new Prerequisite(`audit list: ${show(reply)}`);
      }
      return items(reply);
    };
    let before: Record<string, unknown>[] = [];
    await p.step('audit list answers { items }', async () => {
      before = await trail();
      return [true, `${before.length} entries`];
    });
    const id = await p.fixture('a change', () => p.post('/workspaces/create', { user: GRACE, body: { name: 'Audited' } }));
    await p.step('a change adds one entry { userId, action, at }', async () => {
      const after = await trail();
      const last = after.at(-1);
      return [after.length === before.length + 1 && matches(last, { userId: GRACE, action: (a: unknown) => typeof a === 'string' && a.length > 0 }) && last?.at !== undefined, `${before.length} → ${after.length}, last ${JSON.stringify(last)}`];
    });
    const steady = async (name: string, send: () => Promise<Reply>) =>
      p.step(name, async () => {
        const start = (await trail()).length;
        const reply = await send();
        const end = (await trail()).length;
        return [end === start, `${show(reply)}; ${start} → ${end} entries`];
      });
    await steady('a read adds nothing', () => p.post(`${ws(id)}/view`, { user: GRACE }));
    await steady('a change that fails validation adds nothing', () => p.post(`${ws(id)}/rename`, { user: GRACE, body: { name: '' } }));
    await steady('a change a guard refuses adds nothing', () => p.post(`${ws(id)}/rename`, { user: LINUS, body: { name: 'no' } }));
    await p.step('entries are oldest first, each by who made it', async () => {
      const start = (await trail()).length;
      await p.post(`${ws(id)}/rename`, { user: GRACE, body: { name: 'Renamed' } });
      await p.post(`${ws(id)}/projects/create`, { user: GRACE, body: { name: 'P' } });
      const after = await trail();
      const added = after.slice(start);
      const times = after.map((entry) => (typeof entry.at === 'number' ? entry.at : Date.parse(String(entry.at))));
      const ordered = times.every((time, at) => at === 0 || time >= times[at - 1]!);
      const ok = added.length === 2 && added.every((entry) => entry.userId === GRACE) && added[0]!.action !== added[1]!.action && ordered;
      return [ok, `added ${JSON.stringify(added)}; times ordered: ${ordered}`];
    });
  }); // oxfmt-ignore

  await p.run('request log', async () => {
    const id = await p.fixture('a workspace of Linus\'s', () => p.post('/workspaces/create', { user: LINUS, body: { name: 'Logged' } }));
    await p.step('the app logs the URL and the user id of a /workspaces request', async () => {
      const url = `${ws(id)}/view`;
      await p.post(url, { user: LINUS });
      await new Promise((resolve) => setTimeout(resolve, 300));
      // One entry: the line with the URL, and the lines after it up to the next entry, where a
      // logged object goes on.
      // oxlint-disable-next-line no-control-regex -- the escape that starts a terminal color
      const lines = p.logged().replaceAll(/\x1b\[[\d;]*m/g, '').split('\n');
      const user = /user[\w-]*['"]?\s*[:=]?\s*['"]?3\b/i;
      const entryAt = (at: number) => {
        const end = lines.findIndex((one, i) => i > at && /\[Nest\]|^\S/.test(one));
        return lines.slice(at, end === -1 ? at + 5 : Math.min(end, at + 6)).join(' ');
      };
      const at = lines.findIndex((one, i) => one.includes(url) && user.test(entryAt(i)));
      const entry = at === -1 ? undefined : entryAt(at).replaceAll(/\s+/g, ' ');
      return [entry !== undefined, entry?.trim().slice(0, 200) ?? `no entry with ${url} and user 3`];
    }, true);
  }); // oxfmt-ignore

  return p.results;
}
