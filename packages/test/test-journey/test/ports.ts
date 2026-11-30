// The ports the journey's two dev servers listen on, from this repository's table of its ports,
// as this checkout has it: a worktree has them moved into its own block (../../../../ports.ts).
import { port } from '../../../../ports';

export { assertPortsFree } from '../../../../ports';

export const API_PORT = port('journey-api');
export const WEB_PORT = port('journey-web');
