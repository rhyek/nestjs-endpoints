import {
  useApiClient,
  type GreetInput,
  type GreetOutput,
  type RecipesViewOutput,
  type RecipesViewPath,
  type UserCreateOptions,
  type UserCreateOutput,
} from '../../test-app-express/generated/react-query-client';

// What the hooks take and give, in types: each endpoint's request parts and its output, as the
// generated types have them (which `codegen-types` in test-app-express holds equal to the endpoints'
// Zod schemas). The components are never rendered: the type check runs them.

describe("a query hook's types", () => {
  test("takes the endpoint's input as its body, and gives its output as data", () => {
    function Typed() {
      const api = useApiClient();
      type Request = Parameters<typeof api.useGreet>[0];
      expectTypeOf<{ body: GreetInput }>().toExtend<Request>();
      expectTypeOf<{ body: { name: number } }>().not.toExtend<Request>();
      expectTypeOf<{ path: { name: string } }>().not.toExtend<Request>();
      const greet = api.useGreet({ body: { name: 'Ana' } });
      expectTypeOf(greet.data).toEqualTypeOf<GreetOutput | undefined>();
      expectTypeOf(greet.data).not.toBeAny();
      return null;
    }
    expect(Typed).toBeTypeOf('function');
  });

  test("takes the endpoint's path as its path", () => {
    function Typed() {
      const api = useApiClient();
      type Request = Parameters<typeof api.useRecipesView>[0];
      expectTypeOf<{ path: RecipesViewPath }>().toExtend<Request>();
      expectTypeOf<{ path: { recipeId: string } }>().not.toExtend<Request>();
      expectTypeOf<{ body: RecipesViewPath }>().not.toExtend<Request>();
      const view = api.useRecipesView({ path: { recipeId: 1 } });
      expectTypeOf(view.data).toEqualTypeOf<RecipesViewOutput | undefined>();
      return null;
    }
    expect(Typed).toBeTypeOf('function');
  });

  test('gives an error with the status it was answered with', () => {
    function Typed() {
      const api = useApiClient();
      const greet = api.useGreet({ body: { name: 'Ana' } });
      expectTypeOf<NonNullable<typeof greet.error>['status']>().toEqualTypeOf<number>();
      return null;
    }
    expect(Typed).toBeTypeOf('function');
  });
});

describe("a mutation hook's types", () => {
  test("is called with the endpoint's request, and resolves to its output", () => {
    function Typed() {
      const api = useApiClient();
      const create = api.useUserCreate();
      expectTypeOf<Parameters<typeof create.mutateAsync>[0]>().toEqualTypeOf<UserCreateOptions>();
      expectTypeOf<
        Awaited<ReturnType<typeof create.mutateAsync>>
      >().toEqualTypeOf<UserCreateOutput>();
      expectTypeOf(create.data).toEqualTypeOf<UserCreateOutput | undefined>();
      expectTypeOf(create.data).not.toBeAny();
      return null;
    }
    expect(Typed).toBeTypeOf('function');
  });
});
