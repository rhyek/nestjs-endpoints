import { z } from 'zod';
import { recording } from '../../company/order';
import squads from '../router';

export default squads.subrouter({
  context: { path: z.object({ squadId: z.string() }) },
  ...recording('squad'),
});
