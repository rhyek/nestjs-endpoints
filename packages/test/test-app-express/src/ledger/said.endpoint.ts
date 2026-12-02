import router from './router';

export default router.mutation({
  handler: () => {
    return { said: 'hi' };
  },
});
