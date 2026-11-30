import { router } from 'nestjs-endpoints';
import { SecretHeaderGuard } from './secret-header.guard';

export default router({
  baseRoute: 'secured',
  providers: [SecretHeaderGuard],
  guards: [SecretHeaderGuard],
  namespace: true,
});
