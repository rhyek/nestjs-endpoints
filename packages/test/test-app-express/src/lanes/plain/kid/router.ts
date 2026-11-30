import { ran } from '../../../ran.middleware';
import plain from '../router';

export default plain.subrouter({ middleware: [ran('kid')] });
