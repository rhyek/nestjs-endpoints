import workspace from '../router';
import { BillingService } from './billing.service';

// A subrouter of the workspace router: its endpoints have that router's injections too.
export default workspace.subrouter({
  namespace: true,
  providers: [BillingService],
  context: {
    inject: { billing: BillingService },
  },
});
