// What a handler returns, parsed by the endpoint's output and sent.
import type { HttpServer } from '@nestjs/common';
import { ZodSerializationException } from './exceptions';
import type { Schema } from './schema-options';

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
  // A plain object or array is sent as JSON by every adapter; anything else
  // but a string is sent as JSON text, so it gets the JSON content type.
  if (typeof body !== 'string' && !isPlainJson(body)) {
    httpAdapter.setHeader(res, 'Content-Type', 'application/json');
  }
  // Every adapter sends a nil body as an empty one, so `null` is handed to
  // Nest as its JSON text, which each sends as is under the JSON content
  // type above. Replying here instead would end the response before the
  // interceptors and the headers they set (https://github.com/nestjs/nest/issues/10415).
  return body === null ? 'null' : body;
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
