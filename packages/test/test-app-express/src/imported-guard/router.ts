import { router } from 'nestjs-endpoints';
import { OriginGuard, OriginModule } from './tokens';

// Lists a guard that a module it imports provides and exports.
export default router({
  baseRoute: 'imported-guard',
  imports: [OriginModule],
  guards: [OriginGuard],
});
