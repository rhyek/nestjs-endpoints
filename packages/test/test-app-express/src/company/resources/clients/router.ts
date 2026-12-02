import { recording } from '../../order';
import resources from '../router';

export default resources.subrouter({ ...recording('clients') });
