import { UseGuards, UseInterceptors } from '@nestjs/common';
import { recordingOfEndpoint } from '../../order';
import router from './router';

const option = recordingOfEndpoint('option');
const decorator = recordingOfEndpoint('decorator');

// Guards and interceptors in `guards` and `interceptors`, and more through `decorators`.
export default router.query({
  guards: option.guards,
  interceptors: option.interceptors,
  decorators: [UseGuards(...decorator.guards), UseInterceptors(...decorator.interceptors)],
  handler() {
    this.log.entries.push('both handler');
    return null;
  },
});
