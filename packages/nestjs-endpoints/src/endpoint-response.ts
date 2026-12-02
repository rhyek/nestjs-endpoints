// What a handler returns, parsed by the endpoint's output and sent.
import { type HttpServer, StreamableFile } from '@nestjs/common';
import { ZodSerializationException } from './exceptions';
import type { Schema } from './schema-options';
import { sharedState } from './shared-state';

/** What a handler returned, parsed by the output schema; as it came without `output`. */
export function parseOutput(result: unknown, outputSchema: Schema | undefined): unknown {
  if (!outputSchema) {
    return result;
  }
  const parsed = outputSchema.safeParse(result);
  if (!parsed.success) {
    throw new ZodSerializationException(parsed.error);
  }
  return parsed.data;
}

/**
 * Sets a response's status and content type, and returns the body to hand Nest to send. A
 * response that has no body (`hasBody` false: a HEAD's, or a `204` or `205`) gets neither.
 */
export function sendResponse(
  httpAdapter: HttpServer,
  res: unknown,
  status: number,
  body: unknown,
  hasBody: boolean,
): unknown {
  httpAdapter.status(res, status);
  if (!hasBody) {
    return undefined;
  }
  return bodyToSend(httpAdapter, res, body);
}

/**
 * Sets a response's content type where its body needs one, and returns the body to hand Nest
 * to send: an endpoint's own answer, or what an async interceptor returned in its place.
 */
export function bodyToSend(httpAdapter: HttpServer, res: unknown, body: unknown): unknown {
  // A plain object or array is sent as JSON by every adapter; anything else
  // but a string or a stream is sent as JSON text, so it gets the JSON content type.
  if (typeof body !== 'string' && !isPlainJson(body) && !isStream(body)) {
    httpAdapter.setHeader(res, 'Content-Type', 'application/json');
  }
  // What awaits the answer is told whether it is the endpoint's `null` (`answered`): an async
  // interceptor's answer in its place is not.
  if (body !== null && typeof res === 'object' && res !== null) {
    sharedState.nullBodies.delete(res);
  }
  // Every adapter sends a nil body as an empty one, so `null` is handed to
  // Nest as its JSON text, which each sends as is under the JSON content
  // type above. Replying here instead would end the response before the
  // interceptors and the headers they set (https://github.com/nestjs/nest/issues/10415).
  if (body === null) {
    // Told to what awaits the endpoint's result, an async interceptor: the body is `null`.
    if (typeof res === 'object' && res !== null) {
      sharedState.nullBodies.add(res);
    }
    return 'null';
  }
  return body;
}

/**
 * What an endpoint answered, of what it handed NestJS to send for `res`: the same, but the
 * `null` it handed as JSON text.
 */
export function answered(res: unknown, sent: unknown): unknown {
  return sent === 'null' &&
    typeof res === 'object' &&
    res !== null &&
    sharedState.nullBodies.has(res)
    ? null
    : sent;
}

/** A stream, as NestJS sends one: a `StreamableFile`, with a content type of its own. */
function isStream(body: unknown): boolean {
  return body instanceof StreamableFile;
}

/**
 * A plain object or an array, which every adapter sends as JSON with its own
 * content type.
 */
function isPlainJson(body: unknown): boolean {
  if (body === null || typeof body !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(body);
  return proto === Object.prototype || proto === Array.prototype;
}
