import router from './router';

export default router.query({
  handler: (given: object) => Object.keys(given).sort(),
});
