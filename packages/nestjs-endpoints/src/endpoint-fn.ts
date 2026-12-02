import {
  applyDecorators,
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Param,
  Query,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  OPTIONAL_PROPERTY_DEPS_METADATA,
  PROPERTY_DEPS_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants.js';
import { HttpAdapterHost, ModulesContainer } from '@nestjs/core';
import type { z } from 'zod';
import { interceptorsOf } from './async-interceptor';
import { mounted } from './descriptors';
import type { BuilderRouter, DefinedOptions } from './endpoint-builders';
import { parseOutput, sendResponse } from './endpoint-response';
import { type EndpointSetup, setUpBy } from './endpoint-setups';
import { validated } from './exceptions';
import { failure } from './failure';
import { assertHooksAreCalled } from './hook-scopes';
import { httpMethods, responseHasBody, STATUSES_WITHOUT_BODY } from './http-methods';
import { fixLines } from './import-suggestion';
import type { InjectOnRequestMap, InjectProvidersMap } from './injections';
import { declaredMembers, ENDPOINT_OWN_MEMBERS } from './instance-members';
import { NamesBesideGuard } from './names-beside.guard';
import {
  convertObject,
  headerProblem,
  type ObjectParameter,
  parametersReader,
} from './object-parameters';
import { endpointDescriptor, operationDecorators, responseDecorator } from './operation';
import {
  assertOneMapPerKey,
  assertPlainPath,
  isEmptyContext,
  mergeContext,
  type RouterContext,
} from './router-context';
import { type EndpointPlace, loadingRouter } from './router-layout';
import { isSameModule, shownSource } from './routing-files';
import { outputOf, type Schema, type SchemaOption } from './schema-options';
import { endpointSetUp, instantiatedIn } from './swagger-schemas';
import { operationName, urlParamNames } from './url-params';
import { fileRoute, joinRoute } from './url-segments';

/**
 * Which react-query helpers the generated SDK gives an endpoint: query hooks
 * for `router.query()`, mutation hooks for `router.mutation()`.
 */
export type EndpointKind = 'query' | 'mutation';

/**
 * An endpoint's options, checked, with the context of the router that builds
 * it under them. `at` starts each error.
 */
function withRouterContext(
  at: string,
  options: DefinedOptions,
  router: Pick<BuilderRouter, 'file' | 'context'> | undefined,
): DefinedOptions {
  if (!router) {
    return options;
  }
  const ownPath = options.path;
  if (router.context.path) {
    assertPlainPath(ownPath, at, `, to merge with the \`path\` of its router (${router.file})`);
  }
  const merged = mergeContext(router.context, {
    inject: options.inject,
    injectOnRequest: options.injectOnRequest,
    // A plain object, checked above, when the router has a `path` to merge.
    path: ownPath as z.ZodObject | undefined,
  });
  return { ...options, ...merged };
}

/** Defines an endpoint of `router`'s `query()` or `mutation()`, called from `file`. */
export function defineEndpoint(
  kind: EndpointKind,
  file: string,
  options: DefinedOptions,
  router: BuilderRouter,
): any {
  const at = `${kind}() in ${shownSource(file)}`;
  // What the endpoint declares itself is read here, where it is defined. What its router
  // gives it is read by each setup, in `build`: a router's context is whole once it loads.
  const {
    method: httpMethod = 'post',
    route: explicitRoute,
    summary,
    description: operationDescription,
    tags,
    guards,
    interceptors,
    decorators,
  } = options;
  // As on a router; before the router's are merged in, which they may replace.
  assertOneMapPerKey({ inject: options.inject, injectOnRequest: options.injectOnRequest }, at);
  const fail = (message: string) => failure(`${at}: ${message}`);
  if (!Object.hasOwn(httpMethods, httpMethod)) {
    const methods = Object.keys(httpMethods)
      .map((m) => `'${m}'`)
      .join(', ');
    throw fail(`\`method\` must be one of ${methods}; got ${JSON.stringify(httpMethod)}.`);
  }
  // `input` and `output` are typed `never` here, where `method` may be any method.
  const inputSchema = options.input as SchemaOption;
  const outputOption: unknown = options.output;
  const { query: querySchema, headers: headersSchema } = options;
  // Converted once: the descriptor of each setup and every request read the same results.
  const query = querySchema && convertObject(querySchema, `The query of ${at}`);
  // The headers the endpoint names, in lowercase as a request has them: those it reads.
  const headers = headersSchema && convertObject(headersSchema, `The headers of ${at}`);
  for (const { name, schema } of headers?.parameters ?? []) {
    const problem = headerProblem(name, schema, headers!.components);
    if (problem) {
      throw fail(`the header \`${name}\` of \`headers\` ${problem}`);
    }
  }
  const { decorator: methodDecorator, input: takesInput, responseBody } = httpMethods[httpMethod];
  if (inputSchema && !takesInput) {
    const name = httpMethod.toUpperCase();
    throw fail(
      `a ${name} endpoint cannot declare \`input\`, since a ${name} request has no body. ` +
        'Use `query` for search parameters, or another `method`.',
    );
  }
  if (outputOption && !responseBody) {
    const name = httpMethod.toUpperCase();
    throw fail(
      `a ${name} endpoint cannot declare \`output\`, since a ${name} response has no body. It ` +
        'answers its success status, or the status of an HTTP exception its handler throws.',
    );
  }
  const output = outputOf(outputOption, fail);
  const outputSchema = output?.schema;
  // The parts of a request the endpoint declares itself, after the `path` its router may add to.
  const ownParts = requestParts({
    query: query && { schema: querySchema!, parameters: query.parameters },
    headers: headers && { schema: headersSchema!, parameters: headers.parameters },
    input: inputSchema,
  });
  /**
   * An endpoint in a router's folder is that router's, the one that file default-exports: built
   * with another, it would have what that one gives.
   */
  const assertOwnedBy = ({ routerFile, routerSite }: EndpointPlace) => {
    const sameFile = isSameModule(router.file, routerFile);
    if (sameFile && routerSite === router.site) {
      return;
    }
    throw failure(
      `${shownSource(file)} is in the folder of ${shownSource(routerFile)} ` +
        (sameFile
          ? 'but is built with another router that file makes. Build it with the router of its ' +
            'folder, the one that file default-exports'
          : `but is built with ${shownSource(router.file)}. Build it with the router of its ` +
            'folder') +
        `:\n\n${fixLines(kind, file, routerFile)}`,
    );
  };
  // Under a key of its own: `this` has the handler's names, and those `inject` declares.
  const httpAdapterHostKey = Symbol('httpAdapterHost');

  class cls {
    readonly [httpAdapterHostKey]?: HttpAdapterHost;

    // Each app that mounts the endpoint instantiates it, with its own modules.
    constructor(
      @Inject(ModulesContainer) modules?: ModulesContainer,
      @Inject(HttpAdapterHost) httpAdapterHost?: HttpAdapterHost,
    ) {
      this[httpAdapterHostKey] = httpAdapterHost;
      built!.members.initialize(this);
      if (modules) {
        // In an app with no router and no root, nothing else would tell.
        if (built!.members.hooks.length > 0) {
          assertHooksAreCalled(modules, cls);
        }
        instantiatedIn(modules);
      }
    }
  }
  const proto = cls.prototype as any;
  // Whether a setup has given the class the guard that refuses a name beside a parameter.
  let refusesNamesBeside = false;
  /** What the last setup built, with the context its router had then. */
  let built: ReturnType<typeof build> | undefined;

  /**
   * The endpoint with what its router gives it: its members, its handler, and `mount`, which
   * places it. Built by the first setup, and again by one whose router's context is another.
   */
  const build = (context: RouterContext) => {
    if (built) {
      // What the build before this one had NestJS inject, by a context this one replaces.
      Reflect.deleteMetadata(PROPERTY_DEPS_METADATA, cls);
      Reflect.deleteMetadata(OPTIONAL_PROPERTY_DEPS_METADATA, cls);
      Reflect.deleteMetadata(ROUTE_ARGS_METADATA, cls, 'handler');
    }
    // A router that gives nothing leaves the endpoint as its own options declare it.
    const giving = !isEmptyContext(context) ? { file: router.file, context } : undefined;
    // The endpoint's options with its router's context merged in.
    const effective = withRouterContext(at, options, giving);
    const pathSchema = effective.path;
    // Its own interceptors, each run of async ones one interceptor of NestJS's, given what its
    // handler is given: built again with each context, as the handler is.
    const own = interceptorsOf(file, interceptors);
    own.settle({
      inject: effective.inject,
      injectOnRequest: effective.injectOnRequest,
      path: pathSchema,
    });
    const inject: NonNullable<InjectProvidersMap> = effective.inject ?? {};
    const injectKeys = Object.keys(inject);
    const injectOnRequest: NonNullable<InjectOnRequestMap> = effective.injectOnRequest ?? {};
    const injectOnRequestKeys = Object.keys(injectOnRequest);
    // The parts of a request the endpoint declares, in the order it validates them.
    const parts = [...requestParts({ path: pathSchema }), ...ownParts];
    // What the handler is given besides the request: the same object for every request.
    const schemas = Object.freeze(
      Object.fromEntries(parts.map(({ name, schema }) => [name, schema])),
    );
    // The success status it answers, and whether its response has a body, known once its
    // decorators are applied.
    let successStatus = 200;
    let hasBody = responseBody;

    const members = declaredMembers(effective, {
      at,
      owner: 'endpoint',
      injected: injectKeys,
      own: ENDPOINT_OWN_MEMBERS,
    });

    members.defineOn(cls, inject, `the endpoint of ${shownSource(file)}`);

    /**
     * Validates the request and calls the handler. `handlerParams` already
     * holds what `injectOnRequest` gave, if anything.
     */
    const callHandler = (
      instance: any,
      handlerParams: Record<string, unknown>,
      raw: readonly unknown[],
    ): unknown => {
      for (const key of injectKeys) {
        handlerParams[key] = instance[key];
      }
      parts.forEach((part, i) => {
        handlerParams[part.name] = part.read(raw[i]);
        if (part.name === 'input') {
          handlerParams.rawInput = raw[i];
        }
      });
      // The instance is `this` in a handler written as a method.
      return (effective.handler as (this: unknown, handlerParams: any) => unknown).call(
        instance,
        handlerParams,
      );
    };

    /**
     * What the endpoint answers with, of what its handler returned: parsed by its output. A
     * response with no body, a HEAD's or a `204` or `205`, has none for a value to be: one
     * returned for it is refused, where it would be dropped without a word.
     */
    const answerOf = (result: unknown): unknown => {
      if (!hasBody && result !== undefined) {
        const [response, instead] = responseBody
          ? [`a response of status ${successStatus}`, 'set another status']
          : [`a ${httpMethod.toUpperCase()} response`, 'give the endpoint another `method`'];
        throw failure(
          `${shownSource(file)}: its handler returned a value, and ${response} has no body. ` +
            `Return nothing, or ${instead}.`,
        );
      }
      return parseOutput(result, outputSchema);
    };

    const send = (instance: any, res: unknown, result: unknown) => {
      const { httpAdapter } = (instance as cls)[httpAdapterHostKey]!;
      return sendResponse(httpAdapter, res, successStatus, answerOf(result), hasBody);
    };

    proto.invoke = async function (
      request: { path?: unknown; query?: unknown; headers?: unknown; input?: unknown } = {},
    ) {
      const result = await callHandler(
        this,
        { schemas },
        parts.map(({ name }) => request[name]),
      );
      return answerOf(result);
    };

    // The handler's parameters, in order: the response (to set its status and
    // content type), what the endpoint validates, then `injectOnRequest`.
    const parameterDecorators: ParameterDecorator[] = [
      Res({ passthrough: true }),
      ...parts.map(({ decorator }) => decorator()),
      ...Object.values(injectOnRequest).map((d) => d.decorator as ParameterDecorator),
    ];
    // A new function each time the endpoint is set up, so that the method
    // decorators a setup applies do not add to the ones an earlier one did.
    // It returns a promise only when the handler does.
    const createHandlerMethod = () =>
      function (this: any, res: unknown, ...request: unknown[]) {
        const handlerParams: Record<string, unknown> = { schemas };
        injectOnRequestKeys.forEach((key, i) => {
          handlerParams[key] = request[parts.length + i];
        });
        const result = callHandler(this, handlerParams, request);
        return isThenable(result)
          ? result.then((r) => send(this, res, r))
          : send(this, res, result);
      };

    const mount: EndpointSetup = (place) => {
      const basePath = place?.basePath ?? '';
      // Outside any router, its URL is its file's path from the working directory.
      const route = explicitRoute
        ? joinRoute(basePath, explicitRoute)
        : fileRoute(place?.folder ?? process.cwd(), basePath, file);
      const url = '/' + route;
      const httpPathPascalName = operationName(url);
      const namespaceChain = place?.namespaceChain ?? [];
      // The path parameters it names, as the router reads them, in order.
      const urlParams = urlParamNames(url);
      const endpointLabel = `endpoint "${httpPathPascalName}" (${httpMethod.toUpperCase()} ${url})`;
      const pathObject = pathSchema && convertObject(pathSchema, `The path of ${endpointLabel}`);
      // Before anything is applied. The URL is whole once a router sets the endpoint up: one
      // evaluated outside any router (a test imports it first) has no base path yet.
      if (place) {
        assertOwnedBy(place);
        // A key the URL lacks is one NestJS never fills, and no path parameter of an OpenAPI
        // document. One its router gives is told apart, as the fix is the router's.
        const notInUrl = (names: string[]) => names.find((name) => !urlParams.includes(name));
        const ofRouter = notInUrl(Object.keys(context.path?.shape ?? {}));
        if (ofRouter) {
          throw failure(
            `${shownSource(file)}: the \`path\` of its router includes the path parameter ` +
              `\`${ofRouter}\`, but its URL, ${url}, has no ` +
              `\`:${ofRouter}\`. Put the endpoint under a \`$${ofRouter}\` folder, or declare ` +
              `the parameter on a router that only has endpoints under one. Its router is ` +
              `${shownSource(router.file)}.`,
          );
        }
        const own = notInUrl(pathObject?.parameters.map(({ name }) => name) ?? []);
        if (own) {
          throw failure(
            `${shownSource(file)}: its \`path\` includes \`${own}\`, but its URL, ` +
              `${url}, has no \`:${own}\`. Remove it from \`path\`, or ` +
              `add it to the URL: a \`$${own}\` folder or file name, or \`:${own}\` in \`route\`.`,
          );
        }
      }
      Object.defineProperty(cls, 'name', { value: `${httpPathPascalName}Endpoint` });
      Controller(route)(cls);
      // A value of a path parameter that is a name beside it is no value: the URL is the name's.
      // Once, as an endpoint may be set up again: where it is defined, then by its router.
      if (urlParams.length > 0 && !refusesNamesBeside) {
        UseGuards(NamesBesideGuard)(cls);
        refusesNamesBeside = true;
      }

      proto.handler = createHandlerMethod();
      parameterDecorators.forEach((decorator, i) => decorator(proto, 'handler', i));

      // The decorators and codegen read the same descriptor.
      const descriptor = endpointDescriptor({
        operationId: httpPathPascalName,
        kind,
        method: httpMethod,
        route: url,
        namespaceChain,
        tags,
        summary,
        description: operationDescription,
        path: pathObject,
        query,
        headers,
        input: inputSchema,
        output,
      });
      const swagger = operationDecorators(cls, descriptor);
      const handlerDescriptor = Object.getOwnPropertyDescriptor(proto, 'handler')!;
      applyDecorators(
        ...swagger.operation,
        methodDecorator(''),
        // The status the endpoint answers, which the handler sets itself: 200, NestJS's own for a
        // POST being 201, unless an `HttpCode` of its decorators sets another.
        HttpCode(200),
        // Before `decorators`, so their guards and interceptors run first.
        ...(guards?.length ? [UseGuards(...guards)] : []),
        ...(own.interceptors.length ? [UseInterceptors(...own.interceptors)] : []),
        ...(decorators ?? []),
        ...swagger.request,
      )(proto, 'handler', handlerDescriptor);
      successStatus = Reflect.getMetadata(HTTP_CODE_METADATA, handlerDescriptor.value) as number;
      if (successStatus < 200 || successStatus > 299) {
        throw failure(
          `${endpointLabel} answers ${successStatus}, which an \`HttpCode\` of its ` +
            '`decorators` sets: an endpoint answers a success status, 2xx. Throw a NestJS HTTP ' +
            'exception for another.',
        );
      }
      hasBody = responseHasBody(httpMethod, successStatus);
      if (descriptor.output && STATUSES_WITHOUT_BODY.has(successStatus)) {
        throw failure(
          `${endpointLabel} answers ${successStatus}, which an \`HttpCode\` of its \`decorators\` ` +
            'sets, and a response of that status has no body, which its `output` describes. Drop ' +
            '`output`, or set another success status.',
        );
      }
      descriptor.status = successStatus;
      // Documented in any case: `@nestjs/swagger` gives an operation a response of its own only
      // when no decorator gives it one.
      responseDecorator(cls, descriptor)(proto, 'handler', handlerDescriptor);
      mounted(cls, descriptor);
      endpointSetUp();
    };
    return { context, members, mount };
  };
  const setup: EndpointSetup = (place) => {
    const context = router.context;
    if (!built || built.context !== context) {
      built = build(context);
    }
    built.mount(place);
  };
  setUpBy(cls, setup);
  // One defined while a router loads its files waits for that router to set it up.
  if (!loadingRouter.getStore()) {
    setup(undefined);
  }

  return cls;
}

/** A part of a request an endpoint declares, by its option's name. */
type RequestPart = {
  name: 'path' | 'query' | 'headers' | 'input';
  schema: Schema;
  /** The NestJS parameter decorator that hands the handler method the part as it comes. */
  decorator: () => ParameterDecorator;
  /** The part as it comes, validated: its schema's output, or the 400 its issues make. */
  read: (raw: unknown) => unknown;
};

/** A `query` or `headers`, with its properties as parameters. */
type ObjectPart = { schema: Schema; parameters: readonly ObjectParameter[] };

/**
 * The parts of a request an endpoint declares, of `path`, `query`, `headers` and `input`, in
 * that order: the order a request validates them, the handler method takes them and `schemas`
 * lists them.
 */
function requestParts({
  path,
  query,
  headers,
  input,
}: {
  path?: Schema;
  query?: ObjectPart;
  headers?: ObjectPart;
  input?: Schema;
}): RequestPart[] {
  const parts: RequestPart[] = [];
  if (path) {
    parts.push({
      name: 'path',
      schema: path,
      decorator: Param,
      read: (raw) => validated(path.safeParse(raw ?? {})),
    });
  }
  if (query) {
    // The search parameters a request has besides the query's are the schema's to refuse.
    const read = parametersReader(query.parameters, { others: 'kept' });
    parts.push({
      name: 'query',
      schema: query.schema,
      decorator: Query,
      read: (raw) => validated(query.schema.safeParse(read(raw))),
    });
  }
  if (headers) {
    // Only the headers it names: a request has others, from browsers and proxies.
    const read = parametersReader(headers.parameters, { others: 'dropped' });
    parts.push({
      name: 'headers',
      schema: headers.schema,
      decorator: Headers,
      read: (raw) => validated(headers.schema.safeParse(read(raw))),
    });
  }
  if (input) {
    parts.push({
      name: 'input',
      schema: input,
      decorator: Body,
      read: (raw) => {
        // A request without a body reads as `{}`, like the other parts, unless the schema
        // accepts a missing body as it is.
        const parsed = input.safeParse(raw);
        return validated(!parsed.success && raw === undefined ? input.safeParse({}) : parsed);
      },
    });
  }
  return parts;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as PromiseLike<unknown> | null)?.then === 'function';
}
