import { Visit } from '../../books';
import { given } from '../../seen';
import one from '../router';

// Gives its endpoints a provider NestJS makes for each request.
export default one.subrouter({
  providers: [Visit],
  context: { inject: { visit: Visit } },
  interceptors: [
    async ({ context, next }) => {
      given.push({ router: 'scoped', visit: context.visit.number });
      await next();
    },
  ],
});
