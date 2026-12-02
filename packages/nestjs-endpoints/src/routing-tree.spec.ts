import { probe, resetProbe } from '../test/probe';
import { pathsOf, tree } from '../test/routing';

beforeEach(resetProbe);

test("a tree's files import the library and the probe", async () => {
  const t = await tree({
    'router.ts': "import { router } from '$lib'; export default router({});",
    'a.endpoint.ts':
      "import r from './router.ts'; import { probe } from '$probe'; probe.calls.push('a'); " +
      'export default r.query({ handler: () => ({}) });',
  });
  await t.load('a.endpoint.ts');
  expect(probe.calls).toEqual(['a']);
});

test("a tree's files given as what they build import the nearest router", async () => {
  const t = await tree({
    'router.ts': { router: { baseRoute: 'api' } },
    'a.endpoint.ts': { query: { handler: () => 'a' } },
    'teams/router.ts': { subrouter: {} },
    'teams/b.endpoint.ts': { mutation: { handler: () => 'b' } },
  });
  const root = (await t.load('router.ts')).default;
  const module = await root;
  expect(pathsOf(module)).toEqual(['api/a']);
  const teams = await (await t.load('teams/router.ts')).default;
  expect(pathsOf(teams)).toEqual(['api/teams/b']);
});
