import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compiled } from '../test/compiled';
import { placeOf } from './router-layout';
import { orderModule } from './router-modules';
import { shown } from './routing-files';

/** The router of `file`, as `placeOf` reads it. */
const subrouterAt = (file: string) => ({ file, site: '3:16', order: orderModule([]) });

/** The place of the router of `file`, at `basePath`, with no namespace. */
const placeAt = (file: string, basePath: string) => ({
  routerFile: file,
  routerSite: '3:16',
  basePath,
  folder: path.dirname(file),
  namespaceChain: [],
  order: orderModule([]),
});

describe('the place of a subrouter', () => {
  test("outside its parent's folder, with no base path of its own, fails naming both source files", () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ne-layout-')));
    const parent = compiled(root, 'endpoints/teams/router.ts');
    const subrouter = compiled(root, 'endpoints/members/router.ts');
    const above = placeAt(parent, 'teams');
    expect(() => placeOf(subrouterAt(subrouter), {}, above)).toThrow(
      `${shown(path.join(root, 'src/endpoints/members/router.ts'))} is a subrouter of ` +
        `${shown(path.join(root, 'src/endpoints/teams/router.ts'))} outside that router's ` +
        'folder, which gives a subrouter its base path. Move it into a folder under its ' +
        'parent, or set its `baseRoute`.',
    );
  });

  test('whose `namespace` is no name for one fails naming its source file', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ne-layout-')));
    const parent = compiled(root, 'endpoints/router.ts');
    const subrouter = compiled(root, 'endpoints/2fa/router.ts');
    const above = placeAt(parent, '');
    expect(() => placeOf(subrouterAt(subrouter), { namespace: true }, above)).toThrow(
      new RegExp(
        `^nestjs-endpoints: ${RegExp.escape(shown(path.join(root, 'src/endpoints/2fa/router.ts')))}: its namespace, "2fa"`,
      ),
    );
  });

  test("in a folder of its parent's whose name begins with `..`, is under its parent", () => {
    const folder = path.resolve('/app/endpoints/teams');
    const above = placeAt(path.join(folder, 'router.ts'), 'teams');
    const place = placeOf(subrouterAt(path.join(folder, '..drafts/router.ts')), {}, above);
    expect(place.basePath).toBe('teams/..drafts');
  });
});
