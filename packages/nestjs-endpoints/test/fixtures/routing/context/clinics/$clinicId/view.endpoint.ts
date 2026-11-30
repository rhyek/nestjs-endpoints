import router from './router';

export default router.query({
  handler: ({ path, access }) => ({ clinicId: path.clinicId, granted: access.granted }),
});
