import {
  createApiClient as createAxiosApiClient,
  type ApiClient as AxiosApiClient,
} from '../generated/axios-client';
import {
  createApiClient as createFetchApiClient,
  type ApiClient as FetchApiClient,
} from '../generated/fetch-client';
import { createApiClient as createFilteredRqApiClient } from '../generated/filtered-react-query-client';
import {
  createApiClient as createRqApiClient,
  type ApiClient as RqApiClient,
} from '../generated/react-query-client';
import { createApiClient as createShopRqApiClient } from '../generated/shop-react-query-client';

// Compile-time assertions.
//
// Leaf signatures flow through the wrapper unchanged — if `createApiClient()`
// ever loses a parameter or narrows its return type, these assignments
// stop type-checking.
const _authLoginPreservesShape: AxiosApiClient['authLogin'] =
  null as unknown as AxiosApiClient['authLogin'];
const _shopCartAddPreservesShape: AxiosApiClient['shop']['cart']['add'] =
  null as unknown as AxiosApiClient['shop']['cart']['add'];
void _authLoginPreservesShape;
void _shopCartAddPreservesShape;

// The react-query wrapper's client must match the fetch client's namespaced
// shape (`interceptors` + the same buckets), and additionally expose
// per-namespace `useXxx` hooks alongside the request functions. Its methods
// take the same request and resolve to the same data as the fetch and axios
// clients'. (Each client has its own copy of Kubb's runtime, whose generic
// types TypeScript does not compare across copies, so the functions themselves
// are not assignable to each other.)
type RqAdd = RqApiClient['shop']['cart']['add'];
type FetchAdd = FetchApiClient['shop']['cart']['add'];
type AxiosAdd = AxiosApiClient['shop']['cart']['add'];
const _rqHasNamespacedRequest: Parameters<FetchAdd>[0]['body'] =
  null as unknown as Parameters<RqAdd>[0]['body'];
const _rqHasNamespacedData: Awaited<ReturnType<FetchAdd>>['data'] = null as unknown as Awaited<
  ReturnType<RqAdd>
>['data'];
const _fetchHasAxiosRequest: Parameters<AxiosAdd>[0]['body'] =
  null as unknown as Parameters<FetchAdd>[0]['body'];
const _fetchHasAxiosData: Awaited<ReturnType<AxiosAdd>>['data'] = null as unknown as Awaited<
  ReturnType<FetchAdd>
>['data'];
const _rqHasHooksAlongsideRequestFunctions: RqApiClient['shop']['cart']['useAdd'] =
  null as unknown as RqApiClient['shop']['cart']['useAdd'];
void _rqHasNamespacedRequest;
void _rqHasNamespacedData;
void _fetchHasAxiosRequest;
void _fetchHasAxiosData;
void _rqHasHooksAlongsideRequestFunctions;

describe('namespace codegen wrappers', () => {
  test('full react-query client exposes every namespace bucket plus paired hooks', () => {
    // Build a client without making any HTTP calls — we only inspect
    // structure here.
    const client = createRqApiClient({ baseURL: 'http://localhost' });
    const keys = Object.keys(client);
    expect(keys).toEqual(expect.arrayContaining(['shop', 'articles', 'secured', 'interceptors']));
    expect(keys).not.toContain('axios');
    // Un-namespaced ops sit at root in BOTH request-function and hook form.
    expect(typeof client.authLogin).toBe('function');
    expect(typeof client.useAuthLogin).toBe('function');
    // Namespaced buckets carry both request functions and the hook for each op.
    expect(typeof client.shop.promoToday).toBe('function');
    expect(typeof client.shop.usePromoToday).toBe('function');
    expect(typeof client.shop.cart.add).toBe('function');
    expect(typeof client.shop.cart.useAdd).toBe('function');
    expect(typeof client.shop.category.list).toBe('function');
    expect(typeof client.shop.category.useList).toBe('function');
    expect(typeof client.shop.recipes.create).toBe('function');
    expect(typeof client.shop.recipes.useCreate).toBe('function');
    expect(typeof client.articles.latest).toBe('function');
    expect(typeof client.articles.useLatest).toBe('function');
    expect(typeof client.secured.me).toBe('function');
    expect(typeof client.secured.useMe).toBe('function');
  });

  test('filtered shop react-query client contains only the shop namespace', () => {
    const client = createShopRqApiClient({ baseURL: 'http://localhost' });
    const keys = Object.keys(client);
    expect(keys).toEqual(['interceptors', 'shop']);
    expect(typeof client.shop.promoToday).toBe('function');
    expect(typeof client.shop.usePromoToday).toBe('function');
    expect(typeof client.shop.cart.add).toBe('function');
    expect(typeof client.shop.cart.useAdd).toBe('function');
    expect(typeof client.shop.recipes.create).toBe('function');
    expect(typeof client.shop.recipes.useCreate).toBe('function');
    // Buckets that belong to other top-level namespaces must not exist
    // on the filtered client.
    expect('articles' in client).toBe(false);
    expect('secured' in client).toBe(false);
    // Un-namespaced flat operations (e.g. greet) are also excluded
    // when a filter is in effect.
    expect('greet' in client).toBe(false);
    expect('useGreet' in client).toBe(false);
  });

  test('operations Kubb filters out keep their call, without hooks or options', () => {
    const client = createFilteredRqApiClient({
      baseURL: 'http://localhost',
    });
    // `exclude`d, and `query: false` by `override`.
    for (const [bucket, name, hook] of [
      [client.shop, 'stats', 'useStats'],
      [client.shop, 'promoToday', 'usePromoToday'],
    ] as const) {
      expect(typeof bucket[name as keyof typeof bucket]).toBe('function');
      expect(hook in bucket).toBe(false);
      expect('queryOptions' in bucket[name as keyof typeof bucket]).toBe(false);
    }
    // Untouched by the filters.
    expect(typeof client.shop.cart.useAdd).toBe('function');
    expect(typeof client.shop.cart.add.queryOptions).toBe('function');
  });

  test.each([
    ['axios', createAxiosApiClient, ['interceptors', 'axios']],
    ['fetch', createFetchApiClient, ['interceptors']],
  ] as const)('the %s wrapper omits hooks but mirrors the namespaced shape', (_, create, own) => {
    const client = create({ baseURL: 'http://localhost' });
    expect(typeof client.shop.cart.add).toBe('function');
    // Its output is non-React and must not carry hook references.
    expect('useAdd' in client.shop.cart).toBe(false);
    expect('useAuthLogin' in client).toBe(false);
    // Beside the namespaces, Kubb's `interceptors`, and the axios client's instance.
    expect(Object.keys(client).filter((key) => ['axios', 'interceptors'].includes(key))).toEqual(
      own,
    );
  });
});
