import { z } from 'zod';
import router from './router';

// Answers the text `null`, which is no `null`.
export default router.mutation({ output: z.string(), handler: () => 'null' });
