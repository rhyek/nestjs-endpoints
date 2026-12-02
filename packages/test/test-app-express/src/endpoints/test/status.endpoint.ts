import router from '../router';

// A GET, so a readiness probe (scripts/test.sh's start_server) can reach it.
export default router.query({
  method: 'get',
  handler: () => {
    return {
      health: 'ok',
    };
  },
});
