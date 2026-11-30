import router from './router';

// Served at its router's own base path, `/lanes/:id`.
export default router.query({ handler: ({ path }) => `at ${path.id}` });
