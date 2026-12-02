import router from './router';

export default router.query({
  handler() {
    // The router's own.
    expectTypeOf(this).not.toHaveProperty('own');
    return ['own' in this, 'mine' in this];
  },
});
