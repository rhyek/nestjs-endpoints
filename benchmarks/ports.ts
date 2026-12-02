// The apps' ports, from this repository's table of its ports (../ports.ts); a worktree has them
// moved into its own block.
import { port } from '../ports.ts';

export const ports = {
  'nestjs-endpoints-app': port('benchmark-nestjs-endpoints-app'),
  'nestjs-app': port('benchmark-nestjs-app'),
} as const;
