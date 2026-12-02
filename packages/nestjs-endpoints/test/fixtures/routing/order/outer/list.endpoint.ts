import { hooks } from '../log';
import router from './router';

export default router.query({ ...hooks('outer endpoint'), handler: () => null });
