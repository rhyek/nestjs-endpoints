import { router } from '../../../../../src/endpoint-router';
import { Access } from '../access';
import { Clock, ClockModule } from '../clock';

export default router({
  baseRoute: 'solo',
  imports: [ClockModule],
  providers: [Access],
  context: {
    inject: { access: Access, clock: Clock },
  },
});
