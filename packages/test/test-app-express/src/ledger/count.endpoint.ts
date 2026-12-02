import router from './router';

export default router.query({
  method: 'get',
  handler: () => ({ count: 3 }),
});
