import router from './router';

// A HEAD endpoint: it answers with no body.
export default router.query({ method: 'head', handler: () => undefined });
