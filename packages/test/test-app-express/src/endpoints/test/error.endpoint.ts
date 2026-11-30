import router from '../router';

export default router.query({
  handler: () => Promise.reject(new Error('test')),
});
