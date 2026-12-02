import { router } from 'nestjs-endpoints';
import { AuthService } from './auth.service';

// The router of a module of the app's own, which imports it.
export default router({
  baseRoute: 'auth',
  providers: [AuthService],
});
