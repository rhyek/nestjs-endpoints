import { z } from 'zod';
import router from './router';

// Headers the endpoint declares: one required, one optional and coerced, beside a query.
export default router.query({
  method: 'get',
  query: z.object({ full: z.coerce.boolean().optional() }),
  headers: z.object({
    'x-tenant': z.string().min(1).meta({ description: 'The tenant the request is for' }),
    'x-limit': z.coerce.number().int().optional(),
  }),
  output: z.object({ tenant: z.string(), limit: z.number().nullable(), full: z.boolean() }),
  handler: ({ query, headers }) => ({
    tenant: headers['x-tenant'],
    limit: headers['x-limit'] ?? null,
    full: query.full ?? false,
  }),
});
