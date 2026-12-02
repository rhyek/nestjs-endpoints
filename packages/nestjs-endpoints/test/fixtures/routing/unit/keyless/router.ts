import { z } from 'zod';
import root from '../router';

// A `path` with no key.
export default root.subrouter({ context: { path: z.object({}) } });
