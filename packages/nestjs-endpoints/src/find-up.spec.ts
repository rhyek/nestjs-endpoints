import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findUp } from './find-up';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ne-find-up-')));
fs.mkdirSync(path.join(root, 'a/b/c'), { recursive: true });
fs.writeFileSync(path.join(root, 'a/marker'), '');
fs.writeFileSync(path.join(root, 'a/b/c/marker'), '');

test.each([
  ['in the folder itself', 'a/b/c', 'a/b/c/marker'],
  ['in the nearest folder above', 'a/b', 'a/marker'],
])('finds it %s', (_, dir, found) => {
  expect(findUp(path.join(root, dir), 'marker')).toBe(path.join(root, found));
});

test('finds nothing where no folder up to the root has it', () => {
  expect(findUp(path.join(root, 'a/b'), 'no-such-marker-anywhere')).toBeUndefined();
});
