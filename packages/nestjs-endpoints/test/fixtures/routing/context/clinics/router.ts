import { router } from '../../../../../src/endpoint-router';
import { Access } from '../access';

export default router({
  baseRoute: 'clinics',
  providers: [Access],
  context: {
    inject: { access: Access },
  },
});
