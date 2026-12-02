import router from './router';

export default router.mutation({ handler: ({ visit }) => ({ visit: visit.number }) });
