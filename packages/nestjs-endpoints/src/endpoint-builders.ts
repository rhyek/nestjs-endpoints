import type { Type } from '@nestjs/common';
import type { z } from 'zod';
import type { AsyncInterceptor } from './async-interceptor';
import { defineEndpoint, type EndpointKind } from './endpoint-fn';
import { getCallsiteFile } from './helpers';
import type { HttpMethod } from './http-methods';
import type { Injected, InjectOnRequestMap, InjectProvidersMap } from './injections';
import type {
  EndpointOwnMembers,
  InjectNaming,
  InstanceOptions,
  MethodsMap,
} from './instance-members';
import type {
  GivenContext,
  MergeablePath,
  MergedPath,
  Overriding,
  RouterContext,
  WithoutKeys,
} from './router-context';
import type { Guard, Interceptor } from './router-lineage';
import type { ObjectSchemaUnion, SchemaOption } from './schema-options';

type MaybePromise<T> = T | Promise<T>;

/** `T` when the endpoint declares the option `S`, else nothing. */
type IfDeclared<S, T> = S extends undefined ? object : T;

// The types from here to `InvokeReturn` are this module's own, and not exported: a project
// that emits declarations spells an endpoint's type out with them, which it could not do with
// the types of a module the package does not export.

/** What `invoke()` resolves to: the body the output schema surfaces. */
type InvokeReturn<OS extends SchemaOption> = OS extends undefined ? any : z.output<OS>;

// The two maps are not constrained here and in `EndpointControllerClass`:
// a router's merged with an endpoint's is a map only once both are known.
type HandlerMethod<
  InjectProviders = undefined,
  InjectOnRequestParameters = undefined,
  InputSchema extends SchemaOption = undefined,
  PathSchema extends SchemaOption = undefined,
  QuerySchema extends SchemaOption = undefined,
  HeadersSchema extends SchemaOption = undefined,
  OutputSchema extends SchemaOption = undefined,
  // Whether the endpoint's response has no body, a HEAD's: its handler then returns nothing.
  Bodiless extends boolean = false,
> = (
  // What its routers and the endpoint give it, as an async interceptor of its router is given
  // its router's: one type for both.
  params: GivenContext<InjectProviders, InjectOnRequestParameters, PathSchema> &
    IfDeclared<QuerySchema, { query: z.output<QuerySchema> }> &
    IfDeclared<HeadersSchema, { headers: z.output<HeadersSchema> }> &
    IfDeclared<InputSchema, { input: z.output<InputSchema>; rawInput: unknown }> & {
      schemas: IfDeclared<PathSchema, { path: PathSchema }> &
        IfDeclared<QuerySchema, { query: QuerySchema }> &
        IfDeclared<HeadersSchema, { headers: HeadersSchema }> &
        IfDeclared<InputSchema, { input: InputSchema }>;
    },
) => Bodiless extends true
  ? // Not `undefined`: a handler with no `return` is then one, `async` or not.
    MaybePromise<void>
  : OutputSchema extends undefined
    ? MaybePromise<any>
    : MaybePromise<z.input<OutputSchema>>;

/** An `injectOnRequest` with no key of `inject`: the handler has one parameter of each name. */
type OnRequestOnly<OnRequest, Inject> = WithoutKeys<
  OnRequest,
  keyof Inject,
  'is in both inject and injectOnRequest'
>;

/**
 * The raw value of a schema the endpoint declares, under `Key`, which a call may leave out:
 * validation refuses what it requires. An endpoint that declares no such schema takes no key.
 */
type RawOption<Key extends string, S extends SchemaOption> = S extends undefined
  ? { [K in Key]?: never }
  : { [K in Key]?: z.input<S> };

/**
 * `invoke`'s request: the raw `path`, `query`, `headers` and `input`, named as the endpoint's
 * options.
 */
type InvokeRequest<
  InputSchema extends SchemaOption,
  PathSchema extends SchemaOption,
  QuerySchema extends SchemaOption,
  HeadersSchema extends SchemaOption,
> = RawOption<'path', PathSchema> &
  RawOption<'query', QuerySchema> &
  RawOption<'headers', HeadersSchema> &
  RawOption<'input', InputSchema>;

type EndpointControllerClass<
  InjectProviders = undefined,
  InjectOnRequestParameters = undefined,
  InputSchema extends SchemaOption = undefined,
  PathSchema extends SchemaOption = undefined,
  QuerySchema extends SchemaOption = undefined,
  HeadersSchema extends SchemaOption = undefined,
  OutputSchema extends SchemaOption = undefined,
  Properties = object,
  Methods = object,
> = Type<
  EndpointInstance<
    InjectProviders,
    InjectOnRequestParameters,
    InputSchema,
    PathSchema,
    QuerySchema,
    HeadersSchema,
    OutputSchema
  > &
    Properties &
    Methods
>;

type EndpointInstance<
  InjectProviders,
  InjectOnRequestParameters,
  InputSchema extends SchemaOption,
  PathSchema extends SchemaOption,
  QuerySchema extends SchemaOption,
  HeadersSchema extends SchemaOption,
  OutputSchema extends SchemaOption,
> = {
  handler: HandlerMethod<
    InjectProviders,
    InjectOnRequestParameters,
    InputSchema,
    PathSchema,
    QuerySchema,
    HeadersSchema,
    OutputSchema
  >;
  /**
   * Calls the handler without HTTP, with the raw `path`, `query`, `headers` and
   * `input` validated as a request's are: `invoke({ path, query, headers, input })`.
   * Useful for testing.
   */
  invoke: (
    request?: InvokeRequest<InputSchema, PathSchema, QuerySchema, HeadersSchema>,
  ) => MaybePromise<InvokeReturn<OutputSchema>>;
};

type EndpointOptions<
  InjectProviders extends InjectProvidersMap,
  InjectOnRequestParameters extends InjectOnRequestMap,
  Method extends HttpMethod,
  InputSchema extends SchemaOption,
  PathSchema extends ObjectSchemaUnion,
  QuerySchema extends ObjectSchemaUnion,
  HeadersSchema extends ObjectSchemaUnion,
  OutputSchema extends SchemaOption,
  RouterInject extends InjectProvidersMap = undefined,
  RouterInjectOnRequest extends InjectOnRequestMap = undefined,
  RouterPath extends z.ZodObject | undefined = undefined,
  Properties = object,
  Methods = object,
> = {
  /**
   * HTTP method. Leave it out unless a caller other than the generated SDK
   * needs another one, such as a link or redirect that must be a GET. A GET
   * or a HEAD takes no `input`, and a HEAD no `output`: its response has no
   * body.
   *
   * @default 'post'
   */
  method?: Method;
  /**
   * The endpoint's URL, under its router's. By default, inferred from its file's path.
   */
  route?: string;
  /**
   * OpenAPI endpoint summary.
   */
  summary?: string;
  /**
   * What the endpoint does, at more length than its `summary`: the operation's description in
   * an OpenAPI document, and the doc comment of its generated clients' methods.
   */
  description?: string;
  /**
   * OpenAPI endpoint tags.
   */
  tags?: string[];
  /**
   * Input Zod schema: the request's JSON body. A GET or a HEAD carries no
   * body, so an endpoint with `method: 'get'` or `'head'` takes `query`
   * instead.
   *
   * ```ts
   * router.mutation({
   *   input: z.object({
   *     name: z.string(),
   *   }),
   *   handler: ({ input: { name } }) => {}
   * })
   * ```
   */
  // `'get' extends Method` rather than `Method extends 'get'`, which would
  // distribute over a widened `'get' | 'post'` and let `input` through.
  input?: 'get' extends Method ? never : 'head' extends Method ? never : InputSchema;
  /**
   * Path parameters Zod object schema. Keys must match the URL parameter names
   * in the endpoint's URL (e.g. `:recipeId` ↔ `path: { recipeId }`).
   * Path parameters arrive as strings — use `z.coerce` for numbers.
   *
   * With file-based routing, declare path parameters in the filename or
   * folder using a `$`-prefix (e.g. `recipes/$recipeId/view.endpoint.ts`
   * → `recipes/:recipeId/view`).
   *
   * ```ts
   * router.query({
   *   path: z.object({
   *     recipeId: z.coerce.number(),
   *   }),
   *   handler: ({ path: { recipeId } }) => {}
   * })
   * ```
   *
   * An endpoint also has the `path` of the routers it is built with,
   * and declares only its own. A key both declare is the
   * endpoint's.
   */
  path?: PathSchema & MergeablePath<NoInfer<PathSchema>, RouterPath>;
  /**
   * Search parameters Zod schema, an object with one key per parameter.
   * Search params arrive as strings — use `z.coerce` for numbers.
   *
   * ```ts
   * router.query({
   *   method: 'get',
   *   query: z.object({
   *     code: z.string(),
   *   }),
   *   handler: ({ query: { code } }) => {}
   * })
   * ```
   */
  query?: QuerySchema;
  /**
   * Header parameters Zod schema, an object with one key per header, named in lowercase as a
   * request has it. Headers arrive as strings — use `z.coerce` for numbers. A header the
   * schema doesn't name is ignored, whatever the object's strictness.
   *
   * ```ts
   * router.query({
   *   headers: z.object({
   *     'x-tenant': z.string(),
   *   }),
   *   handler: ({ headers }) => headers['x-tenant']
   * })
   * ```
   */
  headers?: HeadersSchema;
  /**
   * Output Zod schema: the body of the endpoint's success response, `200`
   * unless an `HttpCode()` among its `decorators` sets another. For
   * several kinds of result, make it a union, such as a
   * `z.discriminatedUnion()`. In an OpenAPI document, the schema's
   * `.meta({ description })` describes the response too. A `null` output is
   * sent as the JSON `null`. A HEAD endpoint has none: its response has no
   * body.
   *
   * ```ts
   * router.query({
   *   output: z.object({
   *     name: z.string(),
   *   }),
   *   handler: () => ({ name: 'John' })
   * })
   * ```
   */
  output?: 'head' extends Method ? never : OutputSchema;
  /**
   * Inject controller providers at class instance level.
   *
   * ```ts
   * // NestJS controller:
   * ⁣@Controller()
   * class UserController {
   *   constructor(
   *     private readonly userService: UserService,
   *   ) {}
   * }
   *
   * // nestjs-endpoints:
   * router.query({
   *   inject: {
   *     userService: UserService,
   *   },
   *   handler: ({ userService }) => {},
   * })
   * ```
   */
  inject?: InjectNaming<InjectProviders, EndpointOwnMembers>;
  /**
   * Inject parameters at request time (e.g. `@Req()`, `@Session()`).
   *
   * ```ts
   * // NestJS controller:
   * ⁣@Controller()
   * class UserController {
   *   ⁣@Post('/user')
   *   async getUser(@Req() req: Request) {}
   * }
   *
   * // nestjs-endpoints:
   * router.query({
   *   injectOnRequest: {
   *     req: decorated<Request>(Req()),
   *   },
   *   handler: async ({ req }) => {},
   * })
   * ```
   */
  injectOnRequest?: OnRequestOnly<InjectOnRequestParameters, InjectProviders>;
  /**
   * Guards for this endpoint, as `@UseGuards()` on a controller method takes
   * them. They run after its routers' guards, and before any in
   * `decorators`.
   *
   * @example
   *   guards: [AdminGuard]
   */
  guards?: Guard[];
  /**
   * Interceptors for this endpoint, as `@UseInterceptors()` on a controller
   * method takes them, in the order they run: NestJS interceptors, and async
   * interceptors, `async ({ context, req, res, next }) => {}`, given what
   * its handler is given of its routers and its own `inject`,
   * `injectOnRequest` and `path`. They run inside its routers'
   * interceptors, and outside any in `decorators`.
   *
   * @example
   *   interceptors: [AuditInterceptor]
   */
  interceptors?: (
    | Interceptor
    | AsyncInterceptor<
        NoInfer<
          GivenContext<
            Overriding<RouterInject, InjectProviders, InjectOnRequestParameters>,
            Overriding<RouterInjectOnRequest, InjectOnRequestParameters, InjectProviders>,
            MergedPath<RouterPath, PathSchema>
          >
        >
      >
  )[];
  /**
   * Method decorators.
   *
   * ```ts
   * // NestJS controller:
   * ⁣@Controller()
   * class UserController {
   *   ⁣@UseGuards(AuthGuard)
   *   ⁣@Post('/user')
   *   async getUser() {}
   * }
   *
   * // nestjs-endpoints:
   * router.query({
   *   decorators: [UseGuards(AuthGuard)],
   *   handler: async () => {},
   * })
   * ```
   */
  decorators?: MethodDecorator[];
  /**
   * What the endpoint does for a request: it is given the request's parts,
   * as their schemas output them, with what the endpoint and its routers
   * inject, and returns what `output` takes. The handler of an endpoint
   * whose response has no body, a HEAD's, or a `204` or `205` an
   * `HttpCode()` sets, returns nothing: a value it returns fails the
   * request.
   */
  // A conditional, so that the compiler reads it with what it has inferred so far, `output`
  // included, as it types the handler: a handler's return is then typed by the output schema,
  // and keeps the literals the schema names (`{ result: 'taken' }`, as a union of results
  // tells them apart). As a plain function type, its return would be typed by a schema not yet
  // inferred, and widened. In brackets, so that it does not distribute. What the handler is
  // given is read from the other options, never from how the handler destructures it.
  handler: [OutputSchema] extends [unknown]
    ? HandlerMethod<
        NoInfer<Overriding<RouterInject, InjectProviders, InjectOnRequestParameters>>,
        NoInfer<Overriding<RouterInjectOnRequest, InjectOnRequestParameters, InjectProviders>>,
        NoInfer<InputSchema>,
        NoInfer<MergedPath<RouterPath, PathSchema>>,
        NoInfer<QuerySchema>,
        NoInfer<HeadersSchema>,
        NoInfer<OutputSchema>,
        'head' extends NoInfer<Method> ? true : false
      >
    : never;
} & InstanceOptions<
  Injected<Overriding<RouterInject, InjectProviders, InjectOnRequestParameters>>,
  Properties,
  Methods,
  EndpointOwnMembers
>;

/**
 * A router's `query()` or `mutation()`. It carries the `inject`,
 * `injectOnRequest` and `path` of the router and of the routers above it,
 * which its handlers receive with their own; a key the endpoint declares
 * itself is the endpoint's.
 */
export type EndpointBuilder<
  RouterInject extends InjectProvidersMap = undefined,
  RouterInjectOnRequest extends InjectOnRequestMap = undefined,
  RouterPath extends z.ZodObject | undefined = undefined,
> = <
  InjectProviders extends InjectProvidersMap = undefined,
  InjectOnRequestParameters extends InjectOnRequestMap = undefined,
  Method extends HttpMethod = 'post',
  InputSchema extends SchemaOption = undefined,
  PathSchema extends ObjectSchemaUnion = undefined,
  QuerySchema extends ObjectSchemaUnion = undefined,
  HeadersSchema extends ObjectSchemaUnion = undefined,
  OutputSchema extends SchemaOption = undefined,
  Properties extends object = object,
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  Methods extends MethodsMap = {},
>(
  params: EndpointOptions<
    InjectProviders,
    InjectOnRequestParameters,
    Method,
    InputSchema,
    PathSchema,
    QuerySchema,
    HeadersSchema,
    OutputSchema,
    RouterInject,
    RouterInjectOnRequest,
    RouterPath,
    Properties,
    Methods
  >,
) => EndpointControllerClass<
  Overriding<RouterInject, InjectProviders, InjectOnRequestParameters>,
  Overriding<RouterInjectOnRequest, InjectOnRequestParameters, InjectProviders>,
  InputSchema,
  MergedPath<RouterPath, PathSchema>,
  QuerySchema,
  HeadersSchema,
  OutputSchema,
  Properties,
  Methods
>;

export type EndpointBuilders<
  RouterInject extends InjectProvidersMap = undefined,
  RouterInjectOnRequest extends InjectOnRequestMap = undefined,
  RouterPath extends z.ZodObject | undefined = undefined,
> = {
  /**
   * Defines an endpoint that reads. The generated react-query client gives
   * it query helpers: `useX`, `queryKey`, `queryOptions`. It is a POST whose
   * `input` is the JSON body unless it declares another `method`.
   *
   * ```ts
   * export default router.query({
   *   input: z.object({ id: z.number() }),
   *   output: userSchema,
   *   inject: { users: UsersService },
   *   handler: ({ input, users }) => users.find(input.id),
   * });
   * ```
   */
  query: EndpointBuilder<RouterInject, RouterInjectOnRequest, RouterPath>;
  /**
   * Defines an endpoint that changes something. The generated react-query
   * client gives it mutation helpers: `useX`, `mutationKey`,
   * `mutationOptions`. It is a POST whose `input` is the JSON body unless it
   * declares another `method`.
   *
   * ```ts
   * export default router.mutation({
   *   input: z.object({ name: z.string() }),
   *   output: userSchema,
   *   inject: { users: UsersService },
   *   handler: ({ input, users }) => users.create(input.name),
   * });
   * ```
   */
  mutation: EndpointBuilder<RouterInject, RouterInjectOnRequest, RouterPath>;
};

/** The router whose `query()` or `mutation()` builds an endpoint, and what it gives the endpoint. */
export type BuilderRouter = {
  file: string;
  /** Where in its file it is made, `line:column`: it tells the routers one file makes apart. */
  site: string;
  readonly context: RouterContext;
};

/**
 * A router's `query()` and `mutation()`. Every endpoint is a POST whose `input` is the JSON body,
 * unless it declares another `method`; the builder decides which react-query helpers the
 * generated SDK gives it. An endpoint carries the router it is built with however it is loaded,
 * on its own in a test too, and reads `router.context` when it is set up: one defined before
 * another router listed this one has what that router gives too.
 */
export function routerBuilders(router: BuilderRouter): EndpointBuilders<any, any, any> {
  // Each calls `getCallsiteFile()` itself, so that the endpoint's URL is
  // inferred from the file that calls it. The builders' generics only shape
  // the types; `defineEndpoint` sees the options as plain values.
  const build =
    (kind: EndpointKind): EndpointBuilder<any, any, any> =>
    (options) =>
      defineEndpoint(kind, getCallsiteFile(), options as DefinedOptions, router);
  return { query: build('query'), mutation: build('mutation') };
}

/** An endpoint's options as `defineEndpoint` reads them. */
export type DefinedOptions = EndpointOptions<
  InjectProvidersMap,
  InjectOnRequestMap,
  HttpMethod,
  SchemaOption,
  ObjectSchemaUnion,
  ObjectSchemaUnion,
  ObjectSchemaUnion,
  SchemaOption
>;
