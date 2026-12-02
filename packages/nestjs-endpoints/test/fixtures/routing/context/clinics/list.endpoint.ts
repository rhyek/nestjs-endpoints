import router from './router';

export default router.query({ handler: ({ access }) => access.granted });
