import root from '../router';
import { Service } from '../services';

export default root.subrouter({ context: { inject: { service: Service } } });
