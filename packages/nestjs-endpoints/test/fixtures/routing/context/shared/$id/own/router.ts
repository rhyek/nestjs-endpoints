import { Access } from '../../../access';
import { Clock, ClockModule } from '../../../clock';
import item from '../router';

// Lists a provider its parent's parent has: this router has an instance of its own. The
// module it imports again is the one its parent's parent imports.
export default item.subrouter({
  imports: [ClockModule],
  providers: [Access],
  context: {
    inject: { clock: Clock },
  },
});
