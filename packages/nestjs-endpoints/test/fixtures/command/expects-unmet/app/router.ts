import { router } from '../../../../../src/endpoint-router';
import shared from '../shared/router';

// The app's root, which lists the library's router and gives its endpoints nothing.
export default router({ externalRouters: [shared] });
