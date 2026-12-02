import { z } from 'zod';
import { HelloService } from './hello.service';
import router from './router';

export const greetInput = z.object({
  name: z.string(),
});

export default router.query({
  input: greetInput,
  output: z.string(),
  inject: {
    helloService: HelloService,
  },
  handler: ({ input, helloService }) => helloService.greet(input.name),
});
