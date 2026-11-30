import fs from 'node:fs';
import path from 'node:path';
import semver from 'semver';

/** The Node.js versions the package supports: its `engines.node`. */
export const SUPPORTED_NODE: string = (
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8')) as {
    engines: { node: string };
  }
).engines.node;

/**
 * Throws on a Node.js version the package doesn't support. A package manager only warns of one,
 * unless it is set to refuse it, and some don't read `engines` at all.
 */
export function checkNodeVersion(version: string): void {
  // A nightly or prerelease of a supported line is supported too.
  if (!semver.satisfies(version, SUPPORTED_NODE, { includePrerelease: true })) {
    throw new Error(
      `nestjs-endpoints supports Node.js ${SUPPORTED_NODE}, and this is Node.js ${version}. ` +
        'See https://nestjs-endpoints.dev/reference/node-versions.',
    );
  }
}

// As the package is imported, before anything else of it runs (./index.ts imports this first).
checkNodeVersion(process.versions.node);
