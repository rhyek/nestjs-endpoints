import root from '../router';
import { Clock, Users } from '../services';

export default root.subrouter({ context: { inject: { users: Users, clock: Clock } } });
