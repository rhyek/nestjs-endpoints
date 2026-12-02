import ledger from '../router';

// Answers the text `null` in place of its endpoint's `null`: what the ledger router's async
// interceptor is given is the text.
export default ledger.subrouter({
  interceptors: [
    async ({ next }) => {
      await next();
      return 'null';
    },
  ],
});
