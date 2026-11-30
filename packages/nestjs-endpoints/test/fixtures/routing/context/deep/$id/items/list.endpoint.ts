import router from './router';

export default router.query({
  handler: ({ path, access }) => ({ id: path.id, granted: access.granted }),
});
