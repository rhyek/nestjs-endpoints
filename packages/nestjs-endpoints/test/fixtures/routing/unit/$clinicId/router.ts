import { z } from 'zod';
import root from '../router';

/** The `path` this router gives its endpoints. */
export const clinicParams = z.object({ clinicId: z.uuid() });

export default root.subrouter({ context: { path: clinicParams } });
