import { hooks } from '../../../log';
import plain from '../router';

export default plain.subrouter({ ...hooks('leaf') });
