import { router } from 'nestjs-endpoints';

export default router({
  // Folder name is 'blog' but it mounts at '/articles'.
  baseRoute: 'articles',
  // `namespace: true` with an explicit baseRoute mirrors the baseRoute
  // value — segment becomes 'articles', not 'blog'.
  namespace: true,
});
