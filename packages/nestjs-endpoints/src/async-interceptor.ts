// A router's async interceptors: the functions among its `interceptors`, each of which runs
// before and after the rest of a request, around `await next()`, with what the router gives
// its endpoints. `interceptorsOf` makes NestJS interceptors of a router's list, and
// `runAround` runs the functions of one of them for a request.

import {
  type CallHandler,
  type ExecutionContext,
  type HttpServer,
  Inject,
  Injectable,
  type NestInterceptor,
  type Type,
} from '@nestjs/common';
import { ApplicationConfig, HttpAdapterHost } from '@nestjs/core';
import { from, lastValueFrom } from 'rxjs';
import { z } from 'zod';
import { descriptorOf } from './descriptors';
import { answered, bodyToSend } from './endpoint-response';
import { validated } from './exceptions';
import { failure } from './failure';
import { responseHasBody } from './http-methods';
import { injectInto } from './injections';
import { classPipesOf, requestValues } from './request-values';
import type { RouterContext } from './router-context';
import type { Interceptor } from './router-lineage';
import { shownSource } from './routing-files';

/**
 * What an app declares of itself, once, for the package's types: its application type, as it
 * gives it to `NestFactory.create()`. An async interceptor's `req` and `res` are then typed as
 * that app's HTTP adapter has them, and are `any` while it declares none.
 *
 * ```ts
 * declare module 'nestjs-endpoints' {
 *   interface Register {
 *     app: NestExpressApplication;
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Register {}

/** The application type an app declares in `Register`; none until it does. */
type RegisteredApp = Register extends { app: infer App } ? App : undefined;

/**
 * The request and response of an application type, as its HTTP adapter types them:
 * `NestFastifyApplication`'s and `NestNodeApplication`'s are their adapters' own.
 * `NestExpressApplication`'s adapter is typed with Express's global `Express.Request` and
 * `Express.Response`, which are empty but for what an app adds to them: its `Request` and
 * `Response` are those of the Express app it also names, as `request` and `response`.
 */
export type HttpOf<App> = App extends {
  getHttpAdapter(): HttpServer<infer Request, infer Response, infer Instance>;
}
  ? Request extends { headers: unknown }
    ? { req: Request; res: Response }
    : Instance extends { request: infer InstanceRequest; response: infer InstanceResponse }
      ? { req: InstanceRequest; res: InstanceResponse }
      : { req: Request; res: Response }
  : { req: any; res: any };

/** The request and response of the app `Register` declares; `any` until it declares one. */
type RegisteredHttp = HttpOf<RegisteredApp>;

/** What an async interceptor is called with. */
export type AsyncInterceptorArgs<Context> = {
  /**
   * What the router gives its endpoints, as a handler has it: `path`, and each key of
   * `context.inject` and `context.injectOnRequest`, of this router over the routers above it.
   */
  context: Context;
  /**
   * The request, as `@Req()` gives it to an endpoint: typed as the app's adapter has it, once
   * the app declares its application type in `Register`.
   */
  req: RegisteredHttp['req'];
  /**
   * The response, as `@Res()` gives it, for its status and headers, not to send it: typed as
   * `req` is. The endpoint sets its own status as its handler returns, so a status set before
   * `await next()` is replaced where the handler runs, and one set after it is the response's.
   */
  res: RegisteredHttp['res'];
  /**
   * Runs the rest of the request, once: the interceptors after this one, validation and the
   * handler. Resolves to what the endpoint answers, and rejects with what was thrown.
   */
  next: () => Promise<unknown>;
};

/**
 * An interceptor of a router written as one function, which runs code before and after the rest
 * of the request, around `await next()`, with what the router gives its endpoints. What it
 * returns replaces the response; returning nothing leaves it the endpoint's.
 *
 * ```ts
 * interceptors: [
 *   async ({ context, next }) => {
 *     const started = Date.now();
 *     await next();
 *     context.metrics.took(Date.now() - started);
 *   },
 * ]
 * ```
 */
// Written as a method's type, whose parameter is compared both ways: a router's options are then
// those of any router, whatever context each gives, as they were with a list of NestJS's own.
export type AsyncInterceptor<Context = any> = {
  interceptor(args: AsyncInterceptorArgs<Context>): unknown;
}['interceptor'];

/**
 * Whether an entry of a router's `interceptors` is an async interceptor: a function, and no
 * class of an interceptor, which NestJS makes. A class is told as NestJS tells a middleware's,
 * by how it is written, as its `intercept` may be a field.
 */
export function isAsyncInterceptor(entry: unknown): entry is AsyncInterceptor {
  if (typeof entry !== 'function') {
    return false;
  }
  const { prototype, name } = entry as { prototype?: { intercept?: unknown }; name: string };
  if (entry.toString().startsWith('class') || typeof prototype?.intercept === 'function') {
    return false;
  }
  // A function with a prototype and a capitalised name is a class as a compiler writes one,
  // whose `intercept` may be set in its constructor: as NestJS tells a middleware class. An
  // arrow or `async` function has no prototype.
  return !(prototype && /^[A-Z]/.test(name));
}

/**
 * A router's `interceptors` as NestJS applies them: its classes and instances as they are, and
 * each run of async interceptors it lists one after another as one interceptor of NestJS's in
 * their place, so that all of them run in the order the list has them. `settle` gives those
 * the context the router gives its endpoints (`AsyncInterceptorHost.settle`).
 */
export function interceptorsOf(
  file: string,
  listed: readonly (Interceptor | AsyncInterceptor)[] | undefined,
): { interceptors: Interceptor[]; settle: (context: GivenToInterceptors) => void } {
  const interceptors: Interceptor[] = [];
  const hosts: AsyncInterceptorHost[] = [];
  let run: AsyncInterceptor[] = [];
  const endRun = () => {
    if (run.length > 0) {
      const host = asyncInterceptorHost({ file, functions: run });
      hosts.push(host);
      interceptors.push(host.interceptor);
      run = [];
    }
  };
  for (const entry of listed ?? []) {
    if (isAsyncInterceptor(entry)) {
      run.push(entry);
    } else {
      endRun();
      interceptors.push(entry);
    }
  }
  endRun();
  return {
    interceptors,
    settle: (context) => {
      for (const host of hosts) {
        host.settle(context);
      }
    },
  };
}

/**
 * What runs async interceptors a router lists one after another: an interceptor of NestJS's,
 * which has their place among the router's interceptors.
 */
type AsyncInterceptorHost = {
  /** NestJS makes one in the router's module, with the providers of the router's context. */
  interceptor: Type<NestInterceptor>;
  /**
   * Gives it the context its router gives its endpoints, once: called as the router's lineage
   * is read, which a router does as it loads, and a router under it does too. What a router
   * gives is settled as the first of them loads, as its endpoints' is: called again, it does
   * nothing.
   */
  settle: (context: GivenToInterceptors) => void;
};

/**
 * What async interceptors are given, as a handler is: a router's context, or an endpoint's,
 * whose `path` may be another schema than a plain object.
 */
export type GivenToInterceptors = Omit<RouterContext, 'path'> & { path?: z.ZodType };

/** The name a provider of the context is injected under: the interceptor has members of its own. */
const provided = (key: string) => `context:${key}`;

type Settled = {
  /** The providers of the context, by key. */
  provides: string[];
  /**
   * Its path parameters: a router's are the keys its schema declares, as a request has those of
   * the folders below too; an endpoint's are all of the request's.
   */
  path?: { schema: z.ZodType; keys?: string[] };
  /**
   * Reads the values of the context's `injectOnRequest` for a request, in an app: made at its
   * first request, for the global pipes the app has.
   */
  values: (config: ApplicationConfig) => ReturnType<typeof requestValues> | undefined;
};

/** Whether an endpoint's response has a body: not a HEAD's, nor a `204` or `205`. */
function hasBody(endpoint: Type): boolean {
  const descriptor = descriptorOf(endpoint);
  return !descriptor || responseHasBody(descriptor.method, descriptor.status);
}

/** The host of the async interceptors `functions`, which the router of `file` lists together. */
function asyncInterceptorHost(router: {
  file: string;
  functions: readonly AsyncInterceptor[];
}): AsyncInterceptorHost {
  const { functions } = router;
  const source = shownSource(router.file);
  let settled: Settled | undefined;

  @Injectable()
  class AsyncInterceptors implements NestInterceptor {
    constructor(
      @Inject(ApplicationConfig) private readonly config: ApplicationConfig,
      @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    ) {}

    intercept(executionContext: ExecutionContext, handler: CallHandler) {
      return from(
        this.contextFor(settled!, executionContext).then(async (context) => {
          const http = executionContext.switchToHttp();
          const res: unknown = http.getResponse();
          const answer = await runAround(
            functions,
            { context, req: http.getRequest(), res },
            async () => {
              // What the endpoint hands NestJS to send, handed on as it is where no function
              // replaces it; the functions are given what it answered, which differs for `null`.
              const sent = await lastValueFrom(handler.handle());
              return { replaced: false, sent, value: answered(res, sent) };
            },
            source,
          );
          return answer.replaced
            ? this.replacement(executionContext.getClass(), res, answer.value)
            : answer.sent;
        }),
      );
    }

    /**
     * What a function returned in place of the endpoint's answer, as NestJS is handed it to
     * send: as an endpoint's own is, a `StreamableFile` with its own content type, and not at
     * all for a response that has no body.
     */
    private replacement(endpoint: Type, res: unknown, body: unknown): unknown {
      if (!hasBody(endpoint)) {
        throw failure(
          `${source}: an async interceptor of its \`interceptors\` returned a value for ` +
            `${endpoint.name}, whose response has no body. Return nothing.`,
        );
      }
      return bodyToSend(this.adapterHost.httpAdapter as HttpServer, res, body);
    }

    /** What the router gives its endpoints, for a request: as a handler has it. */
    private async contextFor(
      { provides, path, values }: Settled,
      executionContext: ExecutionContext,
    ): Promise<Record<string, unknown>> {
      const given: Record<string, unknown> = {};
      for (const key of provides) {
        given[key] = (this as unknown as Record<string, unknown>)[provided(key)];
      }
      if (path) {
        const { params = {} } = executionContext
          .switchToHttp()
          .getRequest<{ params?: Record<string, unknown> }>();
        const { keys } = path;
        given.path = validated(
          path.schema.safeParse(
            keys
              ? Object.fromEntries(keys.filter((key) => key in params).map((k) => [k, params[k]]))
              : params,
          ),
        );
      }
      Object.assign(given, await values(this.config)?.(executionContext));
      return given;
    }
  }
  // As an error names it: NestJS's, of what it cannot inject, and the package's own.
  Object.defineProperty(AsyncInterceptors, 'name', { value: `AsyncInterceptors(${source})` });

  return {
    interceptor: AsyncInterceptors,
    settle: (context) => {
      if (settled) {
        return;
      }
      const [classPipe] = classPipesOf(context.injectOnRequest);
      if (classPipe) {
        throw failure(
          `${source}: \`context.injectOnRequest.${classPipe.key}\` has a pipe given as a class, ` +
            `${classPipe.pipe}, and the async interceptors of the router are given its value ` +
            `outside a handler, where NestJS makes no pipe. Pass an instance: ` +
            `\`new ${classPipe.pipe}()\`.`,
        );
      }
      const inject = context.inject ?? {};
      injectInto(
        AsyncInterceptors.prototype,
        Object.fromEntries(Object.entries(inject).map(([key, token]) => [provided(key), token])),
      );
      const onRequest = context.injectOnRequest ?? {};
      const readers = new WeakMap<ApplicationConfig, ReturnType<typeof requestValues>>();
      settled = {
        provides: Object.keys(inject),
        path: context.path && {
          schema: context.path,
          keys: context.path instanceof z.ZodObject ? Object.keys(context.path.shape) : undefined,
        },
        values: (config) => {
          if (Object.keys(onRequest).length === 0) {
            return undefined;
          }
          let read = readers.get(config);
          if (!read) {
            read = requestValues(onRequest, config);
            readers.set(config, read);
          }
          return read;
        },
      };
    },
  };
}

/**
 * What a request is answered with, as async interceptors leave it: the endpoint's, as NestJS was
 * handed it to send, or what a function returned in its place. `value` is what `next()`
 * resolves to.
 */
export type Answer =
  | { replaced: false; sent: unknown; value: unknown }
  | { replaced: true; value: unknown };

/**
 * Runs `functions` around `rest`, the first of them outermost, each given `base` and its own
 * `next`, and resolves to the answer. A function that returns `undefined`, or what its `next()`
 * resolved to (the same object, or an equal primitive), leaves the answer as the rest of the
 * request gave it; one that returns anything else replaces it. Rejects with what `rest` or a function throws: a function's error over that
 * of what it awaited. `source` names the router, for the errors of a function's misuse.
 */
export function runAround(
  functions: readonly AsyncInterceptor[],
  base: Omit<AsyncInterceptorArgs<unknown>, 'next'>,
  rest: () => Promise<Answer>,
  source: string,
): Promise<Answer> {
  const misused = (what: string) =>
    failure(`${source}: an async interceptor of its \`interceptors\` ${what}`);
  /** A rejection no one need handle: the request fails with it as the function settles. */
  const refused = (error: Error) => {
    const rejection = Promise.reject(error);
    rejection.catch(() => {});
    return rejection;
  };
  const runFrom = (at: number): Promise<Answer> => {
    const fn = functions[at];
    if (!fn) {
      return rest();
    }
    // The rest of the request, once the function has called `next()`.
    let passed: Promise<Answer> | undefined;
    // What the rest of the request answered, once it has.
    let inner: Answer | undefined;
    let returned = false;
    // What it did that no function may: the request fails with it, awaited or not.
    let misuse: Error | undefined;
    const next = () => {
      if (returned) {
        // The request is answered without it: the rest is not its to run any more.
        return refused(misused('called `next()` after it returned.'));
      }
      if (passed) {
        misuse = misused('called `next()` twice.');
        return refused(misuse);
      }
      passed = runFrom(at + 1).then((answer) => (inner = answer));
      const value = passed.then((answer) => answer.value);
      // The function may never await it: its rejection is the request's, as the function settles.
      passed.catch(() => {});
      value.catch(() => {});
      return value;
    };
    let own: Promise<unknown>;
    try {
      own = Promise.resolve(fn({ ...base, next }));
    } catch (error) {
      // A function that is not `async`, and throws.
      own = Promise.reject(error as Error);
    }
    // Whatever the rest of the request does, it ends before the request is answered.
    const ended = async () => {
      await passed?.catch(() => {});
    };
    return own.then(
      async (value: unknown): Promise<Answer> => {
        returned = true;
        if (misuse) {
          await ended();
          throw misuse;
        }
        // What `next()` resolved to, passed on: the answer as it was.
        if (inner && value === inner.value) {
          return inner;
        }
        if (value !== undefined) {
          await ended();
          return { replaced: true, value };
        }
        if (!passed) {
          throw misused(
            'returned nothing without calling `next()`. To stop a request, throw; to answer ' +
              'it, return the answer.',
          );
        }
        // What the rest of the request answered, or its error, which the function caught.
        return passed;
      },
      async (error: unknown) => {
        returned = true;
        await ended();
        throw error;
      },
    );
  };
  return runFrom(0);
}
