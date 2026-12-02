import { IncomingMessage, ServerResponse } from 'node:http';
import root from '../router';
import { RecipesInterceptor } from './recipes.interceptor';
import { RecipesMiddleware } from './recipes.middleware';
import { RecipesRepository } from './repository.service';
import { TestAlsService } from './test-als.service';

export default root.subrouter({
  providers: [RecipesRepository, TestAlsService],
  middleware: [
    RecipesMiddleware,
    (_req: IncomingMessage, _res: ServerResponse, next: () => void) => {
      console.log('Recipes functional middleware');
      next();
    },
    { exclude: ['list'] },
  ],
  interceptors: [RecipesInterceptor],
});
