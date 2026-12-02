import { ast } from '@kubb/ast';
import { queryKeyTransformer } from '@kubb/plugin-react-query';
import { describe, expect, test } from 'vitest';
import { queryKeyWithHeaders } from './query-key';

type Props = Parameters<typeof queryKeyTransformer>[0];

/** The props Kubb gives a key builder, for a `POST /tenant` with parameters `in`. */
function propsOf(...where: ('query' | 'header')[]): Props {
  const node = ast.factory.createOperation({
    operationId: 'Tenant',
    method: 'POST',
    path: '/tenant',
    parameters: where.map((place) =>
      ast.factory.createParameter({
        name: `x-${place}`,
        in: place,
        required: false,
        schema: ast.factory.createSchema({ type: 'string' }),
      }),
    ),
    responses: [],
  } as never);
  return { node, casing: 'camelcase', variant: 'query' } as Props;
}

const headers =
  '...(headers && Object.values(headers).some((value) => value !== undefined) ? [{ headers }] : [])';

describe('the query key of a React Query client', () => {
  test("is Kubb's, then the request's headers for an operation with header parameters", () => {
    const props = propsOf('query', 'header');
    expect(queryKeyWithHeaders()(props)).toEqual([...queryKeyTransformer(props), headers]);
  });

  test("is Kubb's alone for an operation without header parameters", () => {
    const props = propsOf('query');
    expect(queryKeyWithHeaders()(props)).toEqual(queryKeyTransformer(props));
  });

  test("is the user's own, then the request's headers", () => {
    const own = () => ['"v2"'];
    expect(queryKeyWithHeaders(own)(propsOf('header'))).toEqual(['"v2"', headers]);
  });
});
