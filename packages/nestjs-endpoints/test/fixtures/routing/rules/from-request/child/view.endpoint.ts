import router from './router';

export default router.query({
  handler: ({ tenant }) => {
    expectTypeOf(tenant).toEqualTypeOf<{ url: string }>();
    return null;
  },
});
