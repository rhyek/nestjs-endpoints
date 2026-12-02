import router from './router';

export default router.query({
  route: ':tenant/granted',
  handler({ path, access }) {
    expectTypeOf(path).toEqualTypeOf<{ tenant: string }>();
    return [path.tenant, access.granted];
  },
});
