import root from '../router';
import { Clock } from '../services';

export default root.subrouter({ context: { inject: { clock: Clock } } });
