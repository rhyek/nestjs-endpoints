import { decorated } from 'nestjs-endpoints';
import { CurrentUser, type User } from '../../auth/current-user.decorator.js';
import rootRouter from '../router.js';
import { ProjectsService } from './projects.service.js';

export default rootRouter.subrouter({
  namespace: true,
  providers: [ProjectsService],
  context: {
    inject: { projects: ProjectsService },
    injectOnRequest: { user: decorated<User>(CurrentUser()) },
  },
});
