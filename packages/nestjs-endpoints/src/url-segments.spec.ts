import path from 'node:path';
import { operationName } from './url-params';
import { fileRoute, joinRoute, routerFolderSegments } from './url-segments';

describe('a route of parts', () => {
  test.each([
    [['recipes', 'list'], 'recipes/list'],
    [['recipes', '/list'], 'recipes/list'],
    [['recipes', 'list/'], 'recipes/list'],
    [['/api/', 'v1//shared'], 'api/v1/shared'],
    [['venues/:venueId', 'tables/:tableId/view'], 'venues/:venueId/tables/:tableId/view'],
    // At the root.
    [['', 'list'], 'list'],
    [['', '/list'], 'list'],
    [['/'], ''],
    [[], ''],
  ])('of %j is %j', (parts, route) => {
    expect(joinRoute(...parts)).toBe(route);
  });
});

describe("an endpoint file's route", () => {
  // From the folder of its router, here /tmp/app/endpoints.
  const folder = path.join('/tmp', 'app', 'endpoints');
  const routeOf = (rel: string, basePath = '') =>
    fileRoute(folder, basePath, path.join(folder, rel));

  test.each([
    ['recipes/edit/$recipeId.endpoint.ts', 'recipes/edit/:recipeId'],
    ['recipes/$recipeId/check.endpoint.ts', 'recipes/:recipeId/check'],
    ['recipes/$recipeId.view/endpoint.ts', 'recipes/:recipeId/view'],
    ['recipes/$recipeId.delete.endpoint.ts', 'recipes/:recipeId/delete'],
    [
      'restaurant/$restaurantId/recipes/$recipeId.view/endpoint.ts',
      'restaurant/:restaurantId/recipes/:recipeId/view',
    ],
    ['recipes/create.endpoint.ts', 'recipes/create'],
    ['_internal/recipes/list.endpoint.ts', 'recipes/list'],
  ])('of %s is %s', (rel, route) => {
    expect(routeOf(rel)).toBe(route);
  });

  test("is under its router's base path", () => {
    expect(routeOf('list.endpoint.ts', 'api/v1')).toBe('api/v1/list');
  });

  test.each(['', '/'])(
    'of an endpoint.ts at the root, under the base path %j, is the root, named Root',
    (basePath) => {
      expect(routeOf('endpoint.ts', basePath)).toBe('');
      expect(operationName('/' + routeOf('endpoint.ts', basePath))).toBe('Root');
    },
  );

  test('names its operation without its path parameters', () => {
    // The generated clients take them as a typed `path` group.
    expect(operationName('/' + routeOf('recipes/edit/$recipeId.endpoint.ts'))).toBe('RecipesEdit');
    expect(operationName('/' + routeOf('recipes/$recipeId.view/endpoint.ts'))).toBe('RecipesView');
    expect(
      operationName('/' + routeOf('restaurant/$restaurantId/recipes/$recipeId.view/endpoint.ts')),
    ).toBe('RestaurantRecipesView');
  });
});

describe("a folder of a router's inferred base path", () => {
  test.each([
    ['$clinicId', [':clinicId']],
    ['$clinicId.visits', [':clinicId', 'visits']],
    ['visits.$visitId', ['visits', ':visitId']],
  ])('%s names a path parameter, and reads as in an endpoint path', (folder, segments) => {
    expect(routerFolderSegments(folder)).toEqual(segments);
  });

  test.each(['clinics', 'v1.2', '_internal', '..'])(
    '%s is one segment, as it is named',
    (folder) => {
      expect(routerFolderSegments(folder)).toEqual([folder]);
    },
  );
});
