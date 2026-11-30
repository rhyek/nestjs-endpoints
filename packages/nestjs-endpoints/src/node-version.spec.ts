import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkNodeVersion, SUPPORTED_NODE } from './node-version';

const packageJson = path.resolve(import.meta.dirname, '../package.json');

test("is the package's engines.node", () => {
  expect(SUPPORTED_NODE).toBe(JSON.parse(fs.readFileSync(packageJson, 'utf8')).engines.node);
});

test.each(['24.22.0', '24.22.3', '26.9.0', '26.13.1', '27.0.0', '27.0.0-nightly20270101abc'])(
  'takes Node.js %s',
  (version) => {
    expect(() => checkNodeVersion(version)).not.toThrow();
  },
);

test.each(['22.23.5', '24.21.0', '25.9.0', '26.8.2', '26.9.0-rc.1'])(
  'refuses Node.js %s, naming the versions it supports',
  (version) => {
    expect(() => checkNodeVersion(version)).toThrow(
      `nestjs-endpoints supports Node.js ${SUPPORTED_NODE}, and this is Node.js ${version}. ` +
        'See https://nestjs-endpoints.dev/reference/node-versions.',
    );
  },
);

test('the built package checks it as it is imported, before anything else of it', () => {
  const dist = path.resolve(import.meta.dirname, '../dist');
  const index = fs.readFileSync(path.join(dist, 'index.js'), 'utf8');
  // The first import of the entry, so it runs before the modules after it.
  expect(index.match(/^import\s.*$/m)?.[0]).toMatch(/['"]\.\/node-version\.js['"]/);
  // And it loads on this Node.js, which the suite runs on a supported one of.
  expect(
    execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      `await import(${JSON.stringify(pathToFileURL(path.join(dist, 'index.js')).href)}); console.log('loaded');`,
    ]).toString(),
  ).toBe('loaded\n');
});
