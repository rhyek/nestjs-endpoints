import router from './router';

// The one its router's `middleware` leaves out.
export default router.mutation({ handler: ({ path }) => ({ ledger: path.ledgerId }) });
