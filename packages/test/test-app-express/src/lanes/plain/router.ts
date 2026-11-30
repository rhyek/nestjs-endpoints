import { ran } from '../../ran.middleware';
import lanes from '../router';

// With middleware and no endpoint of its own: only a subrouter.
export default lanes.subrouter({ middleware: [ran('plain')] });
