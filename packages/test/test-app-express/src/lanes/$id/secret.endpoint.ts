import router from './router';

export default router.query({ handler: ({ path }) => 'secret ' + path.id });
