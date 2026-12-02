import router from './router';

// The instance its own router made, of the provider the router above gives too.
export default router.mutation({ handler: ({ books }) => ({ instance: books.number }) });
