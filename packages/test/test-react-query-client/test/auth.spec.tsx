import {
  createApiClient,
  useApiClient,
  type FlakyReadOptions,
  type FlakyWriteOptions,
  type MutationOperationOptions,
  type QueryOperationOptions,
} from '../../test-app-express/generated/react-query-client';

// The client takes no `auth` and no `security`: neither its config, nor a hook's `client`, an
// operation's `queryOptions` or `mutationOptions`, or a call, of a query or of a mutation.

test('takes no `auth` or `security` anywhere', () => {
  function Typed() {
    const api = useApiClient();
    type QueryHook = NonNullable<NonNullable<Parameters<typeof api.useFlakyRead>[1]>['client']>;
    type MutationHook = NonNullable<
      NonNullable<Parameters<typeof api.useFlakyWrite<unknown>>[0]>['client']
    >;
    type QueryConfig = NonNullable<Parameters<typeof api.flakyRead.queryOptions>[1]>;
    type MutationConfig = NonNullable<
      Parameters<typeof api.flakyWrite.mutationOptions<unknown>>[0]
    >;
    type Query = Parameters<typeof api.flakyRead<true>>[0];
    type Mutation = Parameters<typeof api.flakyWrite<true>>[0];
    type Config = NonNullable<Parameters<typeof createApiClient>[0]>;
    expectTypeOf<QueryHook>().not.toHaveProperty('auth');
    expectTypeOf<QueryHook>().not.toHaveProperty('security');
    expectTypeOf<MutationHook>().not.toHaveProperty('auth');
    expectTypeOf<MutationHook>().not.toHaveProperty('security');
    expectTypeOf<QueryConfig>().not.toHaveProperty('auth');
    expectTypeOf<QueryConfig>().not.toHaveProperty('security');
    expectTypeOf<MutationConfig>().not.toHaveProperty('auth');
    expectTypeOf<MutationConfig>().not.toHaveProperty('security');
    expectTypeOf<Query>().not.toHaveProperty('auth');
    expectTypeOf<Query>().not.toHaveProperty('security');
    expectTypeOf<Mutation>().not.toHaveProperty('auth');
    expectTypeOf<Mutation>().not.toHaveProperty('security');
    expectTypeOf<QueryOperationOptions<FlakyReadOptions>>().not.toHaveProperty('auth');
    expectTypeOf<QueryOperationOptions<FlakyReadOptions>>().not.toHaveProperty('security');
    expectTypeOf<MutationOperationOptions<FlakyWriteOptions>>().not.toHaveProperty('auth');
    expectTypeOf<MutationOperationOptions<FlakyWriteOptions>>().not.toHaveProperty('security');
    expectTypeOf<Config>().not.toHaveProperty('auth');
    // What each keeps of the options of a request.
    expectTypeOf<QueryHook>().toHaveProperty('signal');
    expectTypeOf<MutationHook>().toHaveProperty('signal');
    expectTypeOf<QueryConfig>().toHaveProperty('signal');
    expectTypeOf<MutationConfig>().toHaveProperty('signal');
    return null;
  }
  expect(Typed).toBeTypeOf('function');
});
