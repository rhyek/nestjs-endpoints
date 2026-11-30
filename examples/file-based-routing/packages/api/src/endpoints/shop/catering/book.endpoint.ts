import { z } from 'zod';
import router from '../router';

// No router.ts at `catering/`, so this endpoint is built with the
// shop router, the nearest above it, and has its namespace chain. `catering`
// contributes to the URL (/shop/catering/book) but not to the SDK tree — the
// generated hook lands at `client.shop.useCateringBook()`.
export default router.mutation({
  input: z.object({
    email: z.email(),
    date: z.coerce.date(),
  }),
  output: z.object({
    confirmed: z.boolean(),
    for: z.string(),
    on: z.string(),
  }),
  handler: ({ input }) => ({
    confirmed: true,
    for: input.email,
    on: input.date.toISOString().slice(0, 10),
  }),
});
