import router from './router';

// Takes a moment, so that two requests for it overlap.
export default router.mutation({
  handler: async ({ path }) => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    return { ledger: path.ledgerId };
  },
});
