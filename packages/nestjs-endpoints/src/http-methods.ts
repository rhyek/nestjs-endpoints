import { Delete, Get, Head, Options, Patch, Post, Put, RequestMethod } from '@nestjs/common';

/** What an endpoint of one HTTP method is, to NestJS and to its request and response. */
type HttpMethodEntry = {
  /** The method decorator of a NestJS route of that method. */
  decorator: (path?: string) => MethodDecorator;
  /** The method as NestJS's route paths have it. */
  requestMethod: RequestMethod;
  /** Whether its request has a body, which an endpoint's `input` describes. */
  input: boolean;
  /** Whether its response has a body, which an endpoint's `output` describes. */
  responseBody: boolean;
};

/** The standard methods a NestJS route can have: TRACE and CONNECT can't be one. */
export const httpMethods = {
  get: { decorator: Get, requestMethod: RequestMethod.GET, input: false, responseBody: true },
  head: { decorator: Head, requestMethod: RequestMethod.HEAD, input: false, responseBody: false },
  post: { decorator: Post, requestMethod: RequestMethod.POST, input: true, responseBody: true },
  put: { decorator: Put, requestMethod: RequestMethod.PUT, input: true, responseBody: true },
  patch: { decorator: Patch, requestMethod: RequestMethod.PATCH, input: true, responseBody: true },
  delete: {
    decorator: Delete,
    requestMethod: RequestMethod.DELETE,
    input: true,
    responseBody: true,
  },
  options: {
    decorator: Options,
    requestMethod: RequestMethod.OPTIONS,
    input: true,
    responseBody: true,
  },
} satisfies Record<string, HttpMethodEntry>;

/** The methods an endpoint may declare; one that omits `method` is a POST. */
export type HttpMethod = keyof typeof httpMethods;

/** The success statuses whose response has no body, whatever the method. */
export const STATUSES_WITHOUT_BODY: ReadonlySet<number> = new Set([204, 205]);

/** Whether a response of `method` and `status` has a body: not a HEAD's, nor a `204` or `205`. */
export function responseHasBody(method: HttpMethod, status: number): boolean {
  return httpMethods[method].responseBody && !STATUSES_WITHOUT_BODY.has(status);
}
