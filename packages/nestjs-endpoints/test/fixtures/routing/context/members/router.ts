import { router } from '../../../../../src/endpoint-router';

// Properties and methods of the router's own: its endpoints and its subrouters have none.
export default router({
  properties: () => ({ own: 1 }),
  methods: { mine() {} },
});
