import { router } from 'nestjs-endpoints';
import { ran } from '../ran.middleware';

// An app's root router, at the root: its base path is `/`.
export default router({ middleware: [ran('root')] });
