import { ran } from '../../ran.middleware';
import names from '../router';

export default names.subrouter({ middleware: [ran('extra')] });
