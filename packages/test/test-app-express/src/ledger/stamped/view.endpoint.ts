import router from './router';

export default router.mutation({ handler: ({ stamp }) => ({ stamp: stamp ?? null }) });
