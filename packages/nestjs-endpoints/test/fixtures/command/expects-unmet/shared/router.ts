import { router } from '../../../../../src/endpoint-router';
import { given } from '../../../../../src/injections';

// A library's router that expects a name the app's root does not give its endpoints.
export default router({ baseRoute: 'shared', expects: { db: given<object>() } });
