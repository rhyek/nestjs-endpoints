import { httpMethods, type HttpMethod, responseHasBody } from './http-methods';

describe('whether a response has a body', () => {
  test.each(Object.keys(httpMethods).filter((method) => method !== 'head') as HttpMethod[])(
    "a %s's has one, but for a 204 or a 205",
    (method) => {
      expect([200, 201, 202, 206].map((status) => responseHasBody(method, status))).toEqual([
        true,
        true,
        true,
        true,
      ]);
      expect([204, 205].map((status) => responseHasBody(method, status))).toEqual([false, false]);
    },
  );

  test("a HEAD's has none, whatever its status", () => {
    expect([200, 201, 204].map((status) => responseHasBody('head', status))).toEqual([
      false,
      false,
      false,
    ]);
  });
});
