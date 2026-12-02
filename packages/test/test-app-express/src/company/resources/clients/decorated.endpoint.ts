import { UseGuards, UseInterceptors } from '@nestjs/common';
import { recordingOfEndpoint } from '../../order';
import router from './router';

const { guards, interceptors } = recordingOfEndpoint('endpoint');

// The same guard and interceptor as `own.endpoint.ts`, through `decorators`.
export default router.query({
  decorators: [UseGuards(...guards), UseInterceptors(...interceptors)],
  handler() {
    this.log.entries.push('decorated handler');
    return null;
  },
});
