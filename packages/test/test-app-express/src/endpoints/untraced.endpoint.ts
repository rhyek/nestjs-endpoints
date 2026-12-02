import router from './router';
import { tracedHeaders, tracedInput, tracedOutput } from './traced.endpoint';

// `traced` without its decorators.
export default router.mutation({
  headers: tracedHeaders,
  input: tracedInput,
  output: tracedOutput,
  handler: ({ input, headers }) => ({ parcel: input.parcel, trace: headers['x-trace'] }),
});
