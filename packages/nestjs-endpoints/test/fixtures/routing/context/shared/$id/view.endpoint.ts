import router from './router';

export default router.query({
  handler: ({ path, visits }) => ({ id: path.id, granted: visits.access.granted }),
});
