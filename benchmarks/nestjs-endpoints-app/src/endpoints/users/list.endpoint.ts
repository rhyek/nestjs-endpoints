import { listUsers, userList } from '../../shared';
import router from '../router';

// GET /users/list
export default router.query({
  method: 'get',
  output: userList,
  handler: () => listUsers(),
});
