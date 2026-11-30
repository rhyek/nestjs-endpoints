import router from './router';

// The same route as `extra/list.endpoint.ts` has, but with a parameter where it has a name.
export default router.query({ handler: ({ path }) => 'list ' + path.id });
