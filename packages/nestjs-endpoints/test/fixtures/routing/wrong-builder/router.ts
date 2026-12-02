import { router } from '../../../../src/endpoint-router';
import { Access } from '../context/access';

export default router({
  providers: [Access],
  context: {
    inject: { access: Access },
  },
});
