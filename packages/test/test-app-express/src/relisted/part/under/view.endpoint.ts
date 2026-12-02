import router from './router';

// What its handler is given by its routers: the names, to set beside its router's function's.
export default router.mutation({
  handler: (given) => ({
    given: Object.keys(given as object).filter((key) => key !== 'schemas'),
  }),
});
