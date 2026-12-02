import { findUser, user, userParams, userQuery } from '../../shared';
import router from '../router';

// GET /user/:userId?include=profile
export default router.query({
  method: 'get',
  path: userParams,
  query: userQuery,
  output: user,
  handler: ({ path, query }) => findUser(path.userId, query.include),
});
