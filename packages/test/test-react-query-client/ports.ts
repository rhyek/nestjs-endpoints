// The port of the app these specs call, from this repository's table of its ports, as this
// checkout has it: a worktree has them moved into its own block (../../../ports.ts).
import { port } from '../../../ports';

export const API_PORT = port('react-query-api');

// `pnpm dev` at the repository's root runs test-app-express on `dev-api` (its `dev` script), and
// this package's `dev` page calls it there (its own `dev` script). Both move with the checkout too.
