import { router } from '../../../../../src/endpoint-router';
import { Access } from '../access';
import { ClockModule } from '../clock';

export default router({
  baseRoute: 'shared',
  imports: [ClockModule],
  providers: [Access],
  context: {
    inject: { access: Access },
  },
});
