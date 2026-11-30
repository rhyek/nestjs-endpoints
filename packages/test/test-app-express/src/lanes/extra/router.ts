import { ran } from '../../ran.middleware';
import lanes from '../router';

// A second subrouter of the lanes router, in a folder with a name.
export default lanes.subrouter({ middleware: [ran('extra')] });
