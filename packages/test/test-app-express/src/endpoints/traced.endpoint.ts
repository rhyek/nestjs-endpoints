import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiExcludeEndpoint,
  ApiExtension,
  ApiHeader,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import router from './router';

export const tracedHeaders = z.object({ 'x-trace': z.string().min(1) });
export const tracedInput = z.object({ parcel: z.string() });
export const tracedOutput = z.object({ parcel: z.string(), trace: z.string() });

// The endpoint `untraced` is, with `@nestjs/swagger` decorators of its own, which add to the app's
// document or redefine what it declares there: its clients are `untraced`'s.
export default router.mutation({
  headers: tracedHeaders,
  input: tracedInput,
  output: tracedOutput,
  decorators: [
    ApiOperation({ operationId: 'Traced2', summary: 'Theirs', description: 'Traced parcels' }),
    ApiTags('tracing'),
    ApiHeader({ name: 'X-Trace', required: false, description: 'Theirs' }),
    ApiHeader({ name: 'X-Request-Id', required: true }),
    ApiQuery({ name: 'verbose', required: false }),
    ApiBody({ schema: { type: 'string' } }),
    ApiConsumes('text/plain'),
    ApiProduces('text/plain'),
    ApiResponse({
      status: 401,
      description: 'Without a trace',
      schema: { type: 'object', properties: { message: { type: 'string' } } },
    }),
    ApiBearerAuth(),
    ApiExtension('x-internal', true),
    ApiExcludeEndpoint(),
  ],
  handler: ({ input, headers }) => ({ parcel: input.parcel, trace: headers['x-trace'] }),
});
