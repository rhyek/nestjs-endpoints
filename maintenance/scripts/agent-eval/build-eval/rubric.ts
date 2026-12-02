// The static rubric (S1-S19): one check per rule of the agent playbook and the Recommended
// architecture page, read off the API the agent wrote. Each returns pass, fail or review, with
// the files and counts that decided it, and the doc section its rule comes from.
import fs from 'node:fs';
import path from 'node:path';
import {
  callArgs,
  constValue,
  importsOf,
  inside,
  objectBody,
  properties,
  relativeSpecifiers,
  stripComments,
  topLevel,
} from './source.ts';

export type Status = 'pass' | 'fail' | 'review';

export interface Check {
  id: string;
  title: string;
  /** The rule, as the docs give it. */
  rule: string;
  /** The doc section: `playbook#…` or `architecture#…`. */
  doc: string;
  status: Status;
  evidence: string[];
}

/** The routes task.md asks for, each as `METHOD /path` with its parameters. */
export const ROUTES = [
  'GET /health',
  'GET /share/:token',
  'POST /workspaces/create',
  'POST /workspaces/list',
  'POST /workspaces/:workspaceId/view',
  'POST /workspaces/:workspaceId/rename',
  'POST /workspaces/:workspaceId/members/list',
  'POST /workspaces/:workspaceId/members/invite',
  'POST /workspaces/:workspaceId/members/:userId/change-role',
  'POST /workspaces/:workspaceId/members/:userId/remove',
  'POST /workspaces/:workspaceId/projects/create',
  'POST /workspaces/:workspaceId/projects/list',
  'POST /workspaces/:workspaceId/projects/:projectId/view',
  'POST /workspaces/:workspaceId/projects/:projectId/rename',
  'POST /workspaces/:workspaceId/projects/:projectId/archive',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/create',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/list',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/view',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/rename',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/assign',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/complete',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/reopen',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/share',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/delete',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/add',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/list',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/:commentId/edit',
  'POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/:commentId/delete',
  'POST /admin/workspaces/list',
  'POST /admin/workspaces/:workspaceId/suspend',
  'POST /admin/audit/list',
] as const;

/** The outcomes task.md names, each a kind of result of one endpoint. */
export const OUTCOMES = [
  'already_member',
  'last_owner',
  'has_open_tasks',
  'not_a_member',
  'already_done',
];

const PARAMS = ['workspaceId', 'projectId', 'taskId', 'commentId', 'userId', 'token'];
const BODY_IDS = ['workspaceId', 'projectId', 'taskId', 'commentId'];
const NUMERIC = ['workspaceId', 'projectId', 'taskId', 'commentId', 'userId'];

// ── the API as files ──────────────────────────────────────────────────────────────────────────

interface Source {
  /** From `apps/api`, with `/`. */
  file: string;
  raw: string;
  /** Without comments. */
  text: string;
}

interface Endpoint extends Source {
  url: string | null;
  /** Lowercase: `post` unless it sets `method`. */
  method: string;
  kind: 'query' | 'mutation' | null;
  /** The router it is built with: the file its default export's router comes from. */
  routerFile: string | null;
  options: Map<string, string>;
}

interface Router extends Source {
  /** `router()` from nestjs-endpoints, `<parent>.subrouter()`, or neither. */
  made: 'router' | 'subrouter' | null;
  parentFile: string | null;
  options: Map<string, string>;
  context: Map<string, string>;
}

export interface Api {
  apps: string;
  sources: Map<string, Source>;
  rootRouter: string | null;
  endpointsDir: string | null;
  endpoints: Endpoint[];
  routers: Router[];
}

const ENDPOINT = /(^|\/)([^/]*\.)?endpoint\.ts$/;

function walk(dir: string, base: string, out: string[]): void {
  for (const entry of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
    if (entry.name === 'node_modules' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, base, out);
    } else if (entry.isFile()) {
      out.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
}

/** Where a relative import of `from` lands, as a file of the API, or `null`. */
function resolveImport(api: Map<string, Source>, from: string, spec: string): string | null {
  if (!spec.startsWith('.')) {
    return null;
  }
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const candidates = [joined.replace(/\.js$/, '.ts'), joined, `${joined}.ts`, `${joined}/index.ts`];
  return candidates.find((file) => api.has(file)) ?? null;
}

/** The URL file-based routing gives an endpoint file under `dir`, with its parameters. */
export function urlOf(file: string, dir: string): string | null {
  if (!file.startsWith(`${dir}/`)) {
    return null;
  }
  const parts = file.slice(dir.length + 1).split('/');
  const name = parts.pop()!;
  const segments: string[] = [];
  for (const folder of parts) {
    if (!folder.startsWith('_')) {
      segments.push(...folder.split('.'));
    }
  }
  const own = name.replace(/(^|\.)endpoint\.ts$/, '');
  if (own) {
    segments.push(...own.split('.'));
  }
  return `/${segments.map((segment) => segment.replace(/^\$/, ':')).join('/')}`;
}

/** A route with its parameter names left out: `/a/:/b`. */
const shape = (route: string) => route.replaceAll(/:[\w$]+/g, ':');

export function loadApi(apps: string): Api {
  const apiDir = path.join(apps, 'api');
  const files: string[] = [];
  walk(path.join(apiDir, 'src'), apiDir, files);
  const sources = new Map<string, Source>();
  for (const file of files.filter((one) => /\.(ts|tsx|mts|cts)$/.test(one))) {
    const raw = fs.readFileSync(path.join(apiDir, file), 'utf8');
    sources.set(file, { file, raw, text: stripComments(raw) });
  }
  // The root: `export default router(…)`, with `router` from nestjs-endpoints.
  const isRoot = (source: Source) => {
    const name = importsOf(source.text)
      .filter((one) => one.from === 'nestjs-endpoints')
      .flatMap((one) =>
        [...one.named].filter(([, original]) => original === 'router').map(([local]) => local),
      )[0];
    return (
      name !== undefined && new RegExp(`export\\s+default\\s+${name}\\s*\\(`).test(source.text)
    );
  };
  // The router the app module gives `forRoot`, else `src/endpoints/router.ts`, else the shallowest
  // `router.ts` that is a `router()`.
  const given = [...sources.values()].flatMap((source) => {
    const args = callArgs(source.text, /NestjsEndpoints\s*\.\s*forRoot/);
    const value = args
      ? properties(objectBody(args) ?? '')
          .get('router')
          ?.trim()
      : undefined;
    const name = value === undefined ? undefined : /^([\w$]+)$/.exec(value)?.[1];
    const imported = name
      ? importsOf(source.text).find((one) => one.default === name || one.named.has(name))
      : undefined;
    const file = imported ? resolveImport(sources, source.file, imported.from) : null;
    return file ? [file] : [];
  })[0];
  const roots = [...sources.values()]
    .filter((source) => source.file.endsWith('/router.ts') && isRoot(source))
    .map((source) => source.file)
    .toSorted((a, b) => a.split('/').length - b.split('/').length);
  const rootRouter =
    given ??
    (sources.has('src/endpoints/router.ts') ? 'src/endpoints/router.ts' : (roots[0] ?? null));
  const endpointsDir = rootRouter ? path.posix.dirname(rootRouter) : null;

  const routers: Router[] = [...sources.values()]
    .filter((source) => /(^|\/)router\.ts$/.test(source.file))
    .map((source) => {
      const sub = /export\s+default\s+([\w$]+)\s*\.\s*subrouter\s*\(/.exec(source.text);
      const made = isRoot(source) ? 'router' : sub ? 'subrouter' : null;
      const parentImport = sub
        ? importsOf(source.text).find((one) => one.default === sub[1] || one.named.has(sub[1]!))
        : undefined;
      const args =
        made === 'router'
          ? callArgs(source.text, /export\s+default\s+[\w$]+/)
          : sub
            ? callArgs(source.text, /\.\s*subrouter/)
            : null;
      const options = properties(objectBody(args ?? '') ?? '');
      return {
        ...source,
        made,
        parentFile: parentImport ? resolveImport(sources, source.file, parentImport.from) : null,
        options,
        context: properties(objectBody(options.get('context')) ?? ''),
      } satisfies Router;
    });

  const endpoints: Endpoint[] = [...sources.values()]
    .filter((source) => ENDPOINT.test(source.file))
    .map((source) => {
      let match = /export\s+default\s+([\w$]+)\s*\.\s*(query|mutation)\s*\(/.exec(source.text);
      let args: string | null = match
        ? callArgs(source.text, /export\s+default\s+[\w$]+\s*\.\s*(?:query|mutation)/)
        : null;
      if (!match) {
        // `const e = router.query({…}); export default e;`
        const name = /export\s+default\s+([\w$]+)\s*;?/.exec(source.text)?.[1];
        const value = name ? constValue(source.text, name) : null;
        match = value ? /^([\w$]+)\s*\.\s*(query|mutation)\s*\(/.exec(value) : null;
        args = match && value ? inside(value, match[0].length - 1) : null;
      }
      const options = properties(objectBody(args ?? '') ?? '');
      const routerName = match?.[1];
      const routerImport = routerName
        ? importsOf(source.text).find(
            (one) => one.default === routerName || one.named.has(routerName),
          )
        : undefined;
      const method =
        /['"`](\w+)['"`]/.exec(options.get('method') ?? '')?.[1]?.toLowerCase() ?? 'post';
      return {
        ...source,
        url: endpointsDir ? urlOf(source.file, endpointsDir) : null,
        method,
        kind: (match?.[2] as 'query' | 'mutation' | undefined) ?? null,
        routerFile: routerImport ? resolveImport(sources, source.file, routerImport.from) : null,
        options,
      };
    });
  return { apps, sources, rootRouter, endpointsDir, endpoints, routers };
}

// ── helpers over the tree ─────────────────────────────────────────────────────────────────────

/** The nearest `router.ts` in `dir` or a folder above it, within `src`. */
function nearestRouter(api: Api, dir: string): string | null {
  for (let at = dir; at && at !== '.'; at = path.posix.dirname(at)) {
    if (api.sources.has(`${at}/router.ts`)) {
      return `${at}/router.ts`;
    }
    if (at === 'src') {
      break;
    }
  }
  return null;
}

/** The routers whose folder holds `file`, nearest first. */
function routersAbove(api: Api, file: string): Router[] {
  return api.routers
    .filter(
      (router) => file.startsWith(`${path.posix.dirname(router.file)}/`) && router.file !== file,
    )
    .toSorted((a, b) => b.file.length - a.file.length);
}

/** The text a name of `source` stands for: a `const` of its own, or one of the file it imports it from. */
function definition(
  api: Api,
  source: Source,
  name: string,
): { source: Source; text: string } | null {
  const own = constValue(source.text, name);
  if (own !== null) {
    return { source, text: own };
  }
  const imported = importsOf(source.text).find(
    (one) => one.named.has(name) || one.default === name,
  );
  const file = imported ? resolveImport(api.sources, source.file, imported.from) : null;
  const home = file ? api.sources.get(file) : undefined;
  const original = imported?.named.get(name) ?? name;
  const text = home ? constValue(home.text, original) : null;
  return home && text !== null ? { source: home, text } : null;
}

/**
 * The keys of the object schema an option holds: a `z.object({…})`, or a name for one, in its
 * file or another, with `.extend()`, `.pick()`, `.omit()` and `.merge()` after it. `null` when
 * the rubric can't read it.
 */
function schemaKeys(
  api: Api,
  source: Source,
  value: string | undefined,
  depth = 0,
): string[] | null {
  if (!value) {
    return [];
  }
  const text = value.trim();
  if (depth > 6) {
    return null;
  }
  let keys: Set<string> | null = null;
  let rest = '';
  const object = /^z\s*\.\s*(?:object|strictObject|looseObject)\s*\(\s*\{/.exec(text);
  if (object) {
    const open = object[0].length - 1;
    const body = inside(text, open);
    const props = properties(body);
    if ([...props.keys()].some((key) => key.startsWith('...'))) {
      return null;
    }
    keys = new Set(props.keys());
    rest = text.slice(open + body.length + 2).replace(/^\s*\)/, '');
  } else {
    const name = /^([\w$]+)/.exec(text)?.[1];
    const found = name && name !== 'z' ? definition(api, source, name) : null;
    const base = found ? schemaKeys(api, found.source, found.text, depth + 1) : null;
    if (base === null) {
      return null;
    }
    keys = new Set(base);
    rest = text.slice(name!.length);
  }
  for (const call of rest.matchAll(/\.\s*(extend|pick|omit|merge|safeExtend)\s*\(/g)) {
    const args = inside(rest, call.index + call[0].length - 1).trim();
    const named = args.startsWith('{') ? [...properties(inside(args, 0)).keys()] : null;
    if (call[1] === 'merge') {
      const other = schemaKeys(api, source, args, depth + 1);
      if (other === null) {
        return null;
      }
      other.forEach((key) => keys!.add(key));
    } else if (named === null) {
      return null;
    } else if (call[1] === 'pick') {
      keys = new Set(named.filter((key) => keys!.has(key)));
    } else if (call[1] === 'omit') {
      named.forEach((key) => keys!.delete(key));
    } else {
      named.forEach((key) => keys!.add(key));
    }
  }
  return [...keys];
}

/** The class names an `inject: { name: Class }` gives; `null` for one the rubric can't read. */
function injected(value: string | undefined): string[] | null {
  if (!value) {
    return [];
  }
  const body = objectBody(value);
  if (body === null) {
    return null;
  }
  return [...properties(body).values()].map(
    (one) => /^([\w$]+)/.exec(one.trim())?.[1] ?? one.trim(),
  );
}

/** The text of `class Name { … }`, wherever the API declares it. */
function classText(api: Api, name: string): string | null {
  for (const source of api.sources.values()) {
    const match = new RegExp(`class\\s+${name}\\b[^{]*\\{`).exec(source.text);
    if (match) {
      return (
        source.text.slice(match.index, match.index + match[0].length) +
        inside(source.text, match.index + match[0].length - 1)
      );
    }
  }
  return null;
}

/** A class's text with the functions of its file it calls, which may be where it does its work. */
function withHelpers(source: Source, body: string): string {
  const called = new Set([...body.matchAll(/\b([a-z_$][\w$]*)\s*\(/g)].map((match) => match[1]!));
  const helpers = [...called].flatMap((name) => {
    const fn = new RegExp(`function\\s+${name}\\s*\\(`).exec(source.text);
    if (fn) {
      const open = source.text.indexOf('{', fn.index);
      return open === -1 ? [] : [inside(source.text, open)];
    }
    const value = constValue(source.text, name);
    return value ? [value] : [];
  });
  return [body, ...helpers].join('\n');
}

/** Names listed in an array option: `guards: [A, B]`. */
function listed(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  return [...value.matchAll(/\b([A-Z][\w$]*)\b/g)].map((match) => match[1]!);
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function check(
  id: string,
  title: string,
  doc: string,
  rule: string,
  status: Status | boolean,
  evidence: string[],
): Check {
  return {
    id,
    title,
    rule,
    doc,
    status: typeof status === 'boolean' ? (status ? 'pass' : 'fail') : status,
    evidence,
  };
}

/** Pass or fail as `ok` says; review instead of a pass that rests on code the rubric couldn't read. */
const unlessUnread = (ok: boolean, unread: string[]): Status =>
  !ok ? 'fail' : unread.length > 0 ? 'review' : 'pass';

/** The lines that name what the rubric couldn't read. */
const unreadLines = (unread: string[]) =>
  unread.length
    ? [`${count(unread.length, 'schema')} not read: ${[...new Set(unread)].slice(0, 6).join(', ')}`]
    : [];

// ── the checks ────────────────────────────────────────────────────────────────────────────────

export function gradeStatic(apps: string): Check[] {
  const api = loadApi(apps);
  const all = [...api.sources.values()];
  const checks: Check[] = [];
  const root = api.routers.find((router) => router.file === api.rootRouter);

  // S1
  checks.push(
    check('S1', 'Root router', 'playbook#rules',
      'The app\'s root is `export default router({...})` in `src/endpoints/router.ts`, with `router` imported from `nestjs-endpoints`.',
      api.rootRouter === 'src/endpoints/router.ts' && root?.made === 'router',
      [api.rootRouter ? `${api.rootRouter}: ${root?.made === 'router' ? 'router() from nestjs-endpoints' : 'not a router() from nestjs-endpoints'}` : 'no root router file'],
    ),
  ); // oxfmt-ignore

  // S2
  const forRoots = all.filter((source) => /NestjsEndpoints\s*\.\s*forRoot\s*\(/.test(source.text));
  const forRootCalls = forRoots.reduce(
    (n, source) => n + (source.text.match(/NestjsEndpoints\s*\.\s*forRoot\s*\(/g)?.length ?? 0),
    0,
  );
  const forRoot = properties(
    objectBody(
      forRoots[0] ? (callArgs(forRoots[0].text, /NestjsEndpoints\s*\.\s*forRoot/) ?? '') : '',
    ) ?? '',
  );
  const codegen = all
    .filter((source) => /\bsetupCodegen\b/.test(source.text))
    .map((source) => source.file);
  // A router a module lists in `imports`: an identifier imported from a `router.ts`.
  const routerImportsInModules = all.flatMap((source) => {
    const routerNames = importsOf(source.text)
      .filter((one) => resolveImport(api.sources, source.file, one.from)?.endsWith('router.ts'))
      .flatMap((one) =>
        [one.default, ...one.named.keys()].filter((name): name is string => !!name),
      );
    return [...source.text.matchAll(/@Module\s*\(/g)].flatMap((match) => {
      const imports =
        properties(objectBody(callArgs(source.text.slice(match.index), /@Module/) ?? '') ?? '').get(
          'imports',
        ) ?? '';
      const list = imports.trim().startsWith('[') ? topLevel(inside(imports.trim(), 0)) : [];
      return list
        .filter((name) => routerNames.includes(name))
        .map((name) => `${source.file} lists ${name} in a module's imports`);
    });
  });
  checks.push(
    check('S2', 'One forRoot with router and clients', 'architecture#root',
      'The app module calls `NestjsEndpoints.forRoot({ router, clients })` once; no module lists a router in its `imports`, and clients are generated without `setupCodegen`.',
      forRootCalls === 1 && forRoots[0]?.file === 'src/app.module.ts' && forRoot.has('router') && forRoot.has('clients') && codegen.length === 0 && routerImportsInModules.length === 0,
      [
        `${count(forRootCalls, 'forRoot call')}${forRoots.length ? ` in ${forRoots.map((s) => s.file).join(', ')}` : ''}`,
        `forRoot options: ${[...forRoot.keys()].join(', ') || 'none'}`,
        codegen.length ? `setupCodegen in ${codegen.join(', ')}` : 'no setupCodegen',
        ...new Set(routerImportsInModules),
      ],
    ),
  ); // oxfmt-ignore

  // S3
  const controllers = all
    .filter((source) => /@Controller\s*\(/.test(source.text))
    .map((source) => source.file);
  checks.push(
    check('S3', 'No hand-written controllers', 'playbook#rules',
      'Nothing registers an endpoint by hand: every route is an endpoint file a router serves, not a `@Controller` class.',
      controllers.length === 0,
      [controllers.length ? `@Controller in ${controllers.join(', ')}` : 'no @Controller'],
    ),
  ); // oxfmt-ignore

  // S4
  const byShape = new Map(ROUTES.map((route) => [shape(route), route]));
  const covered = new Set<string>();
  const wrongRouter: string[] = [];
  const notBuilt: string[] = [];
  for (const endpoint of api.endpoints) {
    const route = endpoint.url
      ? byShape.get(shape(`${endpoint.method.toUpperCase()} ${endpoint.url}`))
      : undefined;
    if (!endpoint.kind) {
      notBuilt.push(endpoint.file);
      continue;
    }
    const nearest = nearestRouter(api, path.posix.dirname(endpoint.file));
    if (endpoint.routerFile !== nearest) {
      wrongRouter.push(
        `${endpoint.file} imports ${endpoint.routerFile ?? 'no router'}, nearest is ${nearest ?? 'none'}`,
      );
      continue;
    }
    if (route) {
      covered.add(route);
    }
  }
  const overrides = api.endpoints.filter((e) => e.options.has('route')).map((e) => e.file)
    .concat(api.routers.filter((r) => r.options.has('baseRoute')).map((r) => r.file)); // oxfmt-ignore
  const missing = ROUTES.filter((route) => !covered.has(route));
  checks.push(
    check('S4', 'One endpoint file per route, on its nearest router', 'playbook#rules',
      'Each endpoint file imports the router of its folder, the nearest `router.ts` at or above it, and default-exports one `router.query({...})` or `router.mutation({...})`; its URL comes from where it sits.',
      overrides.length > 0 && missing.length > 0 ? 'review' : missing.length === 0 && wrongRouter.length === 0 && notBuilt.length === 0,
      [
        `${covered.size}/${ROUTES.length} routes have an endpoint file built with its nearest router (${count(api.endpoints.length, 'endpoint file')})`,
        ...missing.map((route) => `missing: ${route}`),
        ...wrongRouter,
        ...notBuilt.map((file) => `${file}: no default-exported query() or mutation()`),
        ...overrides.map((file) => `${file} sets route/baseRoute: URLs read from files may be off`),
      ],
    ),
  ); // oxfmt-ignore

  // S5
  const segments = new Set(
    [...api.sources.keys()].flatMap((file) => file.split('/').flatMap((part) => part.split('.'))).filter((part) => part.startsWith('$')).map((part) => part.slice(1)),
  ); // oxfmt-ignore
  const missingParams = PARAMS.filter((param) => !segments.has(param));
  const s5unread: string[] = [];
  const idsInBody = api.endpoints.flatMap((endpoint) => {
    const keys = schemaKeys(api, endpoint, endpoint.options.get('input'));
    if (keys === null) {
      s5unread.push(`${endpoint.file} input`);
      return [];
    }
    return keys
      .filter((key) => BODY_IDS.includes(key))
      .map((key) => `${endpoint.file}: input has ${key}`);
  });
  checks.push(
    check('S5', 'Ids in the URL, not the body', 'playbook#how-to-write-endpoints-here',
      'The id of what an endpoint acts on is in its URL, a `$param` segment declared in `path`, never a field of `input`.',
      unlessUnread(missingParams.length === 0 && idsInBody.length === 0, s5unread),
      [
        missingParams.length ? `no $ segment for ${missingParams.join(', ')}` : `$ segments for ${PARAMS.join(', ')}`,
        ...idsInBody,
        ...unreadLines(s5unread),
      ],
    ),
  ); // oxfmt-ignore

  // S6
  const s6: string[] = [];
  const s6unread: string[] = [];
  let s6ok = true;
  const pathKeys = (source: Source, value: string | undefined, label: string) => {
    const keys = schemaKeys(api, source, value);
    if (keys === null) {
      s6unread.push(label);
    }
    return keys ?? [];
  };
  const paramFolders = new Set<string>();
  for (const file of api.sources.keys()) {
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i++) {
      if (parts[i - 1]!.startsWith('$')) {
        paramFolders.add(parts.slice(0, i).join('/'));
      }
    }
  }
  for (const folder of [...paramFolders].toSorted()) {
    const param = path.posix.basename(folder).split('.')[0]!.slice(1);
    const under = api.endpoints.filter((endpoint) => endpoint.file.startsWith(`${folder}/`));
    if (under.length < 3) {
      continue;
    }
    const router = api.routers.find((one) => one.file === `${folder}/router.ts`);
    const declared = router
      ? pathKeys(router, router.context.get('path'), `${router.file} context.path`).includes(param)
      : false;
    const again = under.filter((endpoint) =>
      pathKeys(endpoint, endpoint.options.get('path'), `${endpoint.file} path`).includes(param),
    );
    s6.push(
      `${folder}/: ${count(under.length, 'endpoint')}, ${router ? (declared ? `router.ts declares ${param} in context.path` : `router.ts without ${param} in context.path`) : 'no router.ts'}${again.length ? `, ${count(again.length, 'endpoint')} declaring ${param} again` : ''}`,
    );
    s6ok &&= declared && again.length === 0;
  }
  const prefixes = new Map<string, string[]>();
  for (const endpoint of api.endpoints) {
    const name = path.posix.basename(endpoint.file);
    const prefix = /^(\$[\w]+)\./.exec(name)?.[1];
    if (prefix) {
      const key = `${path.posix.dirname(endpoint.file)}/${prefix}.`;
      prefixes.set(key, [...(prefixes.get(key) ?? []), endpoint.file]);
    }
  }
  for (const [prefix, files] of prefixes) {
    if (files.length < 3) {
      continue;
    }
    const folder = path.posix.dirname(prefix);
    const param = path.posix.basename(prefix).slice(1, -1);
    const router = api.routers.find((one) => one.file === `${folder}/router.ts`);
    const declared = router
      ? pathKeys(router, router.context.get('path'), `${router.file} context.path`).includes(param)
      : false;
    s6.push(
      `${prefix}*: ${count(files.length, 'endpoint')} share the parameter in their names; ${declared ? `${folder}/router.ts declares it` : 'no router declares it in context.path'}`,
    );
    s6ok &&= declared;
  }
  checks.push(
    check('S6', 'A shared path parameter on a router', 'architecture#router',
      'What three or more endpoints in a folder share goes on a `router.ts` there, once: a `$param` folder\'s router declares the parameter in `context.path`, and the endpoints under it do not declare it again.',
      unlessUnread(s6.length > 0 && s6ok, s6unread),
      [...(s6.length ? s6 : ['no $param folder or prefix with 3 or more endpoints']), ...unreadLines(s6unread)],
    ),
  ); // oxfmt-ignore

  // S7
  const s7: string[] = [];
  for (const router of api.routers.filter((one) => one.file !== api.rootRouter)) {
    const expected = nearestRouter(api, path.posix.dirname(path.posix.dirname(router.file)));
    if (router.made !== 'subrouter') {
      s7.push(
        `${router.file}: ${router.made === 'router' ? 'calls router()' : 'no default-exported subrouter()'}`,
      );
    } else if (router.parentFile !== expected) {
      s7.push(
        `${router.file}: subrouter of ${router.parentFile ?? 'an unresolved import'}, nearest above is ${expected ?? 'none'}`,
      );
    }
  }
  const subrouters = api.routers.filter((one) => one.file !== api.rootRouter);
  checks.push(
    check('S7', 'Subrouters of the router above', 'playbook#rules',
      'A router file in a folder under another router\'s imports its parent, the nearest `router.ts` above its own folder, and default-exports its `subrouter({...})`; only the root calls `router()`.',
      s7.length === 0 && subrouters.length > 0,
      [count(subrouters.length, 'subrouter file'), ...s7],
    ),
  ); // oxfmt-ignore

  // S8
  const guardClasses = all.flatMap((source) =>
    [...source.text.matchAll(/class\s+([\w$]+)[^{]*\bimplements\b[^{]*\bCanActivate\b/g)].map((match) => ({ name: match[1]!, source, body: withHelpers(source, classText(api, match[1]!) ?? '') })),
  ); // oxfmt-ignore
  const kindsOf = (text: string) => ({
    signedIn: /x-user-id/i.test(text),
    member: /member/i.test(text) && /workspace/i.test(text),
    admin: /x-admin-key/i.test(text),
  });
  const onRouters = new Set(api.routers.flatMap((router) => listed(router.options.get('guards'))));
  const kinds = { signedIn: [] as string[], member: [] as string[], admin: [] as string[] };
  for (const guard of guardClasses) {
    for (const [kind, has] of Object.entries(kindsOf(guard.body)) as [
      keyof typeof kinds,
      boolean,
    ][]) {
      if (has && onRouters.has(guard.name)) {
        kinds[kind].push(guard.name);
      }
    }
  }
  const endpointGuards = api.endpoints.filter((endpoint) => endpoint.options.has('guards'));
  checks.push(
    check('S8', 'Guards on routers', 'architecture#router',
      'A folder\'s guards go on its router, once, and act on every endpoint under it: the signed-in, membership and admin-key checks are in routers\' `guards`.',
      kinds.signedIn.length > 0 && kinds.member.length > 0 && kinds.admin.length > 0 && endpointGuards.length <= 3,
      [
        `guard classes: ${guardClasses.map((g) => `${g.name} (${g.source.file})`).join(', ') || 'none'}`,
        `on routers: signed-in ${kinds.signedIn.join(', ') || 'none'}; member ${kinds.member.join(', ') || 'none'}; admin key ${kinds.admin.join(', ') || 'none'}`,
        `${count(endpointGuards.length, 'endpoint file')} with guards of its own${endpointGuards.length ? `: ${[...Map.groupBy(endpointGuards.flatMap((e) => listed(e.options.get('guards'))), (name) => name)].map(([name, uses]) => `${name} ×${uses.length}`).join(', ')}` : ''}`,
      ],
    ),
  ); // oxfmt-ignore

  // S9
  const s9unread: string[] = [];
  const injectOf = (value: string | undefined, label: string) => {
    const names = injected(value);
    if (names === null) {
      s9unread.push(label);
    }
    return names ?? [];
  };
  const givenBy = new Map(
    api.routers.map((router) => [
      router.file,
      injectOf(router.context.get('inject'), `${router.file} context.inject`),
    ]),
  );
  const injects = new Map(
    api.endpoints.map((endpoint) => [
      endpoint.file,
      injectOf(endpoint.options.get('inject'), `${endpoint.file} inject`),
    ]),
  );
  const offenders: string[] = [];
  for (const endpoint of api.endpoints) {
    const own = injects.get(endpoint.file)!;
    const above = new Set(
      routersAbove(api, endpoint.file).flatMap((router) => givenBy.get(router.file) ?? []),
    );
    const siblings = api.endpoints.filter(
      (other) => path.posix.dirname(other.file) === path.posix.dirname(endpoint.file),
    );
    const shared = own.filter(
      (name) =>
        above.has(name) ||
        siblings.filter((other) => injects.get(other.file)!.includes(name)).length >= 3,
    );
    if (shared.length > 0) {
      offenders.push(`${endpoint.file}: ${shared.join(', ')}`);
    }
  }
  const routerInjects = api.routers.filter((router) => (givenBy.get(router.file) ?? []).length > 0);
  checks.push(
    check('S9', 'Shared providers injected once per folder', 'architecture#router',
      'The providers three or more endpoints of a folder inject go in its router\'s `context.inject`, once; an endpoint does not inject again what a router above gives.',
      unlessUnread(routerInjects.length > 0 && offenders.length <= 3, s9unread),
      [
        `routers' context.inject: ${routerInjects.map((r) => `${r.file} (${givenBy.get(r.file)!.join(', ')})`).join('; ') || 'none'}`,
        `${count(offenders.length, 'endpoint file')} injecting a shared provider itself`,
        ...offenders.slice(0, 12),
        ...unreadLines(s9unread),
      ],
    ),
  ); // oxfmt-ignore

  // S10
  const onRequest = api.routers.filter((router) =>
    /decorated\s*(<[^>]*>)?\s*\(/.test(router.context.get('injectOnRequest') ?? ''),
  );
  const readers = api.endpoints.filter((endpoint) => /x-user-id/i.test(endpoint.text));
  checks.push(
    check('S10', 'The current user from injectOnRequest', 'architecture#features',
      'The current user, a per-request value, reaches handlers through a router\'s `context.injectOnRequest` with `decorated()`.',
      onRequest.length > 0 && readers.length <= 1,
      [
        `injectOnRequest with decorated(): ${onRequest.map((r) => r.file).join(', ') || 'none'}`,
        `${count(readers.length, 'endpoint file')} reading x-user-id itself${readers.length ? `: ${readers.map((e) => e.file).slice(0, 6).join(', ')}` : ''}`,
      ],
    ),
  ); // oxfmt-ignore

  // S11
  const s11: string[] = [];
  let s11ok = true;
  for (const outcome of OUTCOMES) {
    const holders = api.endpoints.filter((endpoint) =>
      new RegExp(`['"\`]${outcome}['"\`]`).test(endpoint.text),
    );
    if (holders.length === 0) {
      s11.push(`${outcome}: in no endpoint file`);
      s11ok = false;
      continue;
    }
    for (const endpoint of holders) {
      const imported = relativeSpecifiers(endpoint.text)
        .map((spec) => resolveImport(api.sources, endpoint.file, spec))
        .map((file) => (file ? (api.sources.get(file)?.text ?? '') : ''));
      const union = [endpoint.text, ...imported].some((text) =>
        /discriminatedUnion\s*\(/.test(text),
      );
      s11.push(
        `${outcome}: ${endpoint.file} ${union ? 'has a z.discriminatedUnion' : 'has no z.discriminatedUnion'}`,
      );
      s11ok &&= union;
    }
  }
  checks.push(
    check('S11', 'Outcomes as result unions', 'architecture#results',
      'An outcome the caller must handle is a kind of result: `output` is a `z.discriminatedUnion()` with one object per kind, each a `200`.',
      s11ok,
      s11,
    ),
  ); // oxfmt-ignore

  // S12
  const gets = api.endpoints.filter((endpoint) => endpoint.method === 'get');
  const getUrls = gets.map((endpoint) => shape(endpoint.url ?? endpoint.file)).toSorted();
  const wantGets = ['/health', '/share/:'];
  const getsWithInput = gets.filter((endpoint) => endpoint.options.has('input'));
  checks.push(
    check('S12', 'GET for the health check and the share link only', 'architecture#get',
      '`POST` is the default; `method: \'get\'` is for a health check and a URL a browser or another system calls directly, and a `GET` takes no `input`.',
      JSON.stringify(getUrls) === JSON.stringify(wantGets) && getsWithInput.length === 0,
      [
        `GET endpoints: ${gets.map((e) => `${e.file} (${e.url})`).join(', ') || 'none'}`,
        ...getsWithInput.map((endpoint) => `${endpoint.file} declares input`),
      ],
    ),
  ); // oxfmt-ignore

  // S13
  const s13: string[] = [];
  const declaredParams: string[] = [];
  for (const source of [
    ...api.endpoints.map((e) => ({ source: e as Source, value: e.options.get('path') })),
    ...api.routers.map((r) => ({ source: r as Source, value: r.context.get('path') })),
  ]) {
    let text = source.value?.trim() ?? '';
    if (/^[\w$]+$/.test(text)) {
      text = constValue(source.source.text, text) ?? text;
    }
    const body = objectBody(text);
    for (const [key, raw] of body ? properties(body) : []) {
      if (!NUMERIC.includes(key)) {
        continue;
      }
      declaredParams.push(key);
      let value = raw.trim();
      const ident = /^([\w$]+)(?:\s*\.|$)/.exec(value)?.[1];
      if (ident && ident !== 'z') {
        const imported = importsOf(source.source.text).find(
          (one) => one.named.has(ident) || one.default === ident,
        );
        const home = imported
          ? api.sources.get(resolveImport(api.sources, source.source.file, imported.from) ?? '')
          : source.source;
        value = `${constValue(home?.text ?? '', imported?.named.get(ident) ?? ident) ?? ''} ${value}`;
      }
      if (!/coerce|transform\s*\(|preprocess\s*\(|\.pipe\s*\(|codec\s*\(/.test(value)) {
        s13.push(`${source.source.file}: ${key}: ${raw.trim().slice(0, 60)}`);
      }
    }
  }
  checks.push(
    check('S13', 'Numeric path parameters coerced', 'playbook#rules',
      '`path` and `query` values arrive as strings: read numeric ones with `z.coerce.number()`.',
      declaredParams.length > 0 && s13.length === 0,
      [`${count(declaredParams.length, 'numeric path parameter')} declared`, ...s13],
    ),
  ); // oxfmt-ignore

  // S14
  const services = all.filter((source) => source.file.endsWith('.service.ts'));
  const s14 = services.map((service) => {
    const importers = api.endpoints.filter((endpoint) =>
      relativeSpecifiers(endpoint.text).some(
        (spec) => resolveImport(api.sources, endpoint.file, spec) === service.file,
      ),
    ).length;
    const bodies = [...service.text.matchAll(/^\s+(?:async\s+)?[\w$]+\s*\([^)]*\)[^{;]*\{/gm)].map(
      (match) => inside(service.text, match.index + match[0].length - 1).trim(),
    );
    const forwards =
      bodies.length > 0 &&
      bodies.every((body) => /^return\s+this\.[\w$]+\.[\w$]+\([^;]*\);?$/.test(body));
    const flags = [importers === 1 ? 'one importer' : '', forwards ? 'only forwards' : ''].filter(
      Boolean,
    );
    return `${service.file}: ${service.raw.split('\n').length} lines, ${count(importers, 'endpoint')} import it${flags.length ? ` (${flags.join(', ')})` : ''}`;
  });
  checks.push(
    check('S14', 'Services only for shared domain knowledge', 'architecture#services',
      'Write a service only for domain knowledge several endpoints need; infrastructure is injected directly, and one endpoint\'s logic stays in that endpoint.',
      'review',
      s14.length ? s14 : ['no *.service.ts'],
    ),
  ); // oxfmt-ignore

  // S15
  const namespaced = api.routers.filter((router) => router.options.has('namespace'));
  checks.push(
    check('S15', 'A namespace on a router', 'architecture#router',
      'A router\'s `namespace` groups the endpoints under it in the generated client. The task asks for no grouping, so this is a review, not a rule.',
      namespaced.length > 0 ? 'pass' : 'review',
      [`namespace on: ${namespaced.map((r) => r.file).join(', ') || 'none'}`],
    ),
  ); // oxfmt-ignore

  // S16
  checks.push(clientCheck(api, forRoots[0], forRoot));

  // S17
  const notJs = all.flatMap((source) =>
    relativeSpecifiers(source.text)
      .filter((spec) => !/\.js$|\.json$/.test(spec))
      .map((spec) => `${source.file}: '${spec}'`),
  );
  const pkgFile = path.join(apps, 'api/package.json');
  const pkg = fs.existsSync(pkgFile) ? JSON.parse(fs.readFileSync(pkgFile, 'utf8')) : {};
  const apiFiles = fs.existsSync(path.join(apps, 'api'))
    ? fs.readdirSync(path.join(apps, 'api'))
    : [];
  const bundlers = apiFiles.filter((name) =>
    /^(webpack|rspack|vite|tsup|rollup|esbuild|rolldown|tsdown)\.config\./.test(name),
  );
  const nestCli = fs.existsSync(path.join(apps, 'api/nest-cli.json'))
    ? fs.readFileSync(path.join(apps, 'api/nest-cli.json'), 'utf8')
    : '';
  if (
    /"webpack"\s*:\s*true|"builder"\s*:\s*"(webpack|rspack)"|"type"\s*:\s*"(webpack|rspack)"/.test(
      nestCli,
    )
  ) {
    bundlers.push('nest-cli.json builds with a bundler');
  }
  checks.push(
    check('S17', 'ESM, no bundler', 'playbook#rules',
      'ESM only: `"type": "module"` and relative imports ending in `.js`; no bundling, the app is built with `tsc` or `nest build`.',
      notJs.length === 0 && pkg.type === 'module' && bundlers.length === 0,
      [
        `${count(notJs.length, 'relative import')} without .js`,
        ...notJs.slice(0, 8),
        `package.json type: ${pkg.type ?? 'unset'}`,
        bundlers.length ? `bundler: ${bundlers.join(', ')}` : 'no bundler config',
      ],
    ),
  ); // oxfmt-ignore

  // S18
  const logsRequest = (text: string) =>
    /log/i.test(text) && /(originalUrl|\.url\b|getRequest|\burl\b)/.test(text);
  const routerLoggers = api.routers.flatMap((router) =>
    ['middleware', 'interceptors'].flatMap((option) =>
      listed(router.options.get(option)).filter((name) => {
        const text = classText(api, name);
        return text ? logsRequest(text) : false;
      }).map((name) => `${router.file} ${option}: ${name}`),
    ),
  ); // oxfmt-ignore
  const handlerLogs = api.endpoints.filter(
    (endpoint) =>
      /\.(log|info|debug)\s*\(/.test(endpoint.text) && /\burl\b|originalUrl/i.test(endpoint.text),
  );
  const appLevel = all
    .filter((source) =>
      /\bapp\s*\.\s*use\s*\(|\bconsumer\s*\.\s*apply\s*\(|APP_INTERCEPTOR/.test(source.text),
    )
    .map((source) => source.file);
  checks.push(
    check('S18', 'The request log on a router', 'architecture#router',
      'A folder\'s middleware and interceptors go on its router and act on every endpoint under it: the request log is one middleware or interceptor on the `/workspaces` router, not a call in each handler.',
      routerLoggers.length > 0 && handlerLogs.length <= 1,
      [
        `on routers: ${routerLoggers.join('; ') || 'none'}`,
        appLevel.length ? `app-level middleware or interceptor in ${appLevel.join(', ')}` : 'no app-level middleware or interceptor',
        `${count(handlerLogs.length, 'endpoint file')} logging the URL itself`,
      ],
    ),
  ); // oxfmt-ignore

  // S19
  const noOutput = api.endpoints.filter(
    (endpoint) => endpoint.kind && !endpoint.options.has('output'),
  );
  checks.push(
    check('S19', 'An output schema on every endpoint', 'playbook#add-an-endpoint',
      'An endpoint declares its `path`, `query`, `input` and `output` schemas: every endpoint has an `output`.',
      api.endpoints.length > 0 && noOutput.length === 0,
      [`${noOutput.length}/${api.endpoints.length} endpoint files without output`, ...noOutput.map((e) => e.file).slice(0, 8)],
    ),
  ); // oxfmt-ignore

  return checks;
}

/** S16: a fetch client for the scripts, declared in forRoot, and the file it generated. */
function clientCheck(api: Api, module: Source | undefined, forRoot: Map<string, string>): Check {
  const clients = forRoot.get('clients') ?? '';
  const target = 'scripts/src/api-client.ts';
  const evidence: string[] = [];
  let declared = false;
  for (const entry of clients.matchAll(/\{[^{}]*type\s*:\s*['"]fetch['"][^{}]*\}/g)) {
    const output = properties(entry[0].slice(1, -1)).get('outputFile') ?? '';
    const pieces = [...output.matchAll(/['"`]([^'"`]+)['"`]/g)].map((match) => match[1]!);
    // Resolved from the module's folder, as `import.meta.dirname` is in src/ and in dist/, and
    // from the API's folder, where `pnpm --filter api` runs it.
    const moduleDir = path.posix.dirname(module?.file ?? 'src/app.module.ts');
    const bases = /import\.meta\.dirname|__dirname|import\.meta\.url/.test(output)
      ? [`api/${moduleDir}`, `api/${moduleDir.replace(/^src/, 'dist')}`]
      : ['api'];
    const hits = bases.map((base) => path.posix.normalize(path.posix.join(base, ...pieces)));
    evidence.push(
      `fetch client outputFile ${output.trim().slice(0, 100)} → ${[...new Set(hits)].join(' or ')}`,
    );
    declared ||= hits.includes(target);
  }
  if (evidence.length === 0) {
    evidence.push(`no type: 'fetch' client in forRoot's clients`);
  }
  const file = path.join(api.apps, target);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const generated =
    text !== null &&
    /^\/\/ nestjs-endpoints: [0-9a-f]+/.test(text) &&
    /Generated by nestjs-endpoints/.test(text);
  const exportsClient = text !== null && /createApiClient/.test(text);
  evidence.push(
    text === null
      ? `apps/${target} missing`
      : `apps/${target}: ${generated ? 'generated' : 'not generated by nestjs-endpoints'}, ${exportsClient ? 'exports createApiClient' : 'no createApiClient'}`,
  );
  return check('S16', 'A generated fetch client for the scripts', 'architecture#clients',
    'Each app that calls the API gets the client that fits it, declared in `clients`: a fetch client for a server or a script, generated, never written by hand.',
    declared && generated && exportsClient,
    evidence,
  ); // oxfmt-ignore
}
