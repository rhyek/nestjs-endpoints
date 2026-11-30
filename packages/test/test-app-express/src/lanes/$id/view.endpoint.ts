import router from './router';

export default router.query({ handler: ({ path }) => 'view ' + path.id });
