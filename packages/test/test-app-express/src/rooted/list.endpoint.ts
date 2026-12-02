import router from './router';

// Under an app's root router, whose base path is the root.
export default router.query({ handler: () => 'rooted list' });
