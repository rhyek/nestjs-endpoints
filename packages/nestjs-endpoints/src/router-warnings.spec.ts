import path from 'node:path';
import { Logger } from '@nestjs/common';
import basic from '../test/fixtures/routing/basic/router';
import warned from '../test/fixtures/routing/warned/router';
import { fixtures, pathsOf, start, tree } from '../test/routing';
import { NestjsEndpoints } from './nestjs-endpoints';
import { shown } from './routing-files';

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const warnings = () => warn.mock.calls.map((call: unknown[]) => String(call[0]));
const fixture = (name: string) => path.join(fixtures, name);

describe('the root router of an app, with nothing to serve', () => {
  const nothingIn = (directory: string) => `No endpoint files found in ${shown(directory)}.`;

  test('warns when its folder has no endpoint file', async () => {
    const t = await tree({ 'router.ts': { router: {} } });
    await start(NestjsEndpoints.forRoot({ router: (await t.load('router.ts')).default }));
    expect(warnings()).toEqual([nothingIn(t.dir)]);
  });

  test('says nothing of the folder when its endpoint file exports no endpoint: that file is warned of', async () => {
    const t = await tree({ 'router.ts': { router: {} }, 'blank.endpoint.ts': '' });
    await start(NestjsEndpoints.forRoot({ router: (await t.load('router.ts')).default }));
    expect(warnings()).toEqual([
      `${shown(t.path('blank.endpoint.ts'))} default-exports no endpoint, so it serves nothing.`,
    ]);
  });

  test('says nothing when its only router under it has no endpoint file', async () => {
    const t = await tree({ 'router.ts': { router: {} }, 'blog/router.ts': { subrouter: {} } });
    await start(NestjsEndpoints.forRoot({ router: (await t.load('router.ts')).default }));
    expect(warnings()).toEqual([]);
  });

  test('says nothing when it has an endpoint file', async () => {
    await start(NestjsEndpoints.forRoot({ router: basic }));
    expect(warnings()).toEqual([]);
  });

  test('says nothing when it has only routers under it', async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'blog/router.ts': { subrouter: {} },
      'blog/list.endpoint.ts': { query: { handler: () => [] } },
      'team/router.ts': { subrouter: {} },
      'team/list.endpoint.ts': { query: { handler: () => [] } },
    });
    await start(NestjsEndpoints.forRoot({ router: (await t.load('router.ts')).default }));
    expect(warnings()).toEqual([]);
  });

  test('says nothing when it has only the routers it lists', async () => {
    const library = await tree({
      'router.ts': { router: { baseRoute: 'listed' } },
      'in-a-listed-router.endpoint.ts': { query: { handler: () => null } },
    });
    const listed = (await library.load('router.ts')).default;
    const app = await tree({ 'router.ts': { router: { externalRouters: [listed] } } });
    await start(NestjsEndpoints.forRoot({ router: (await app.load('router.ts')).default }));
    expect(warnings()).toEqual([]);
  });
});

test('a router that is not the root says nothing of an empty folder', async () => {
  const t = await tree({ 'router.ts': { router: {} } });
  await start((await t.load('router.ts')).default);
  expect(warnings()).toEqual([]);
});

describe('a file named as an endpoint file that default-exports no endpoint', () => {
  const servesNothing = (file: string) =>
    `${shown(file)} default-exports no endpoint, so it serves nothing.`;

  test('is warned of once, whether it is empty or holds other code', async () => {
    expect(pathsOf(await warned)).toEqual(['real']);
    expect(warnings()).toEqual([
      servesNothing(fixture('warned/blank.endpoint.ts')),
      servesNothing(fixture('warned/unrelated.endpoint.ts')),
    ]);
  });

  test('is warned of when its default export is something else', async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'real.endpoint.ts': { query: { handler: () => 'real' } },
      'settings.endpoint.ts': "export default { url: 'https://example.test' };\n",
      'text.endpoint.ts':
        "// Named as an endpoint file, and exports none.\nexport default 'text';\n",
    });
    const root = (await t.load('router.ts')).default;
    await root;
    expect(warnings()).toEqual([
      servesNothing(t.path('settings.endpoint.ts')),
      servesNothing(t.path('text.endpoint.ts')),
    ]);
  });
});
