import { router } from 'nestjs-endpoints';
import { Tenant } from './tenant';

// Its endpoints inject a request-scoped provider: no app instantiates them until a request.
export default router({ baseRoute: 'crate', providers: [Tenant] });
