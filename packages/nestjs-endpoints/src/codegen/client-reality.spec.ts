import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { adapterOas } from '@kubb/adapter-oas';
import { createKubb } from '@kubb/core';
import { parserTs } from '@kubb/parser-ts';
import { pluginTs, resolverTs } from '@kubb/plugin-ts';
import type { Type } from '@nestjs/common';
import { clientSourceOf } from '../../test/client-source';
import { shapes } from '../../test/endpoint-shapes';
import { generateClient } from './kubb/generate';

// A client is what any generator makes of the app's OpenAPI document. For each shape of
// endpoint, the types of our client and those stock Kubb writes from the same document (its
// OpenAPI adapter, read as ours reads it, and `@kubb/plugin-ts` with none of our naming or
// printing) are the same types: each operation's request (its parameters, headers and body)
// and its responses, and the union of what it answers, every property and its optionality. Only names, and how a type is spelled,
// may differ. The one exception is a success response with no body, a HEAD operation's or a
// `204` or `205`: `void` in our client, `unknown` in stock Kubb's.

const run = promisify(execFile);
const tsc = path.resolve(import.meta.dirname, '../../node_modules/.bin/tsc');

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'nestjs-endpoints-client-reality-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

/** The TypeScript that fails to compile unless `ours` and `stock` agree on each operation. */
function checks(operations: { operationId: string; method: string; status: number }[]): string {
  const lines = [
    "import type * as Ours from './ours/types';",
    "import type * as Stock from './stock/types';",
    '',
    'type Equal<A, B> =',
    '  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;',
    '',
  ];
  for (const { operationId, method, status } of operations) {
    const name = resolverTs.name(operationId);
    lines.push(
      `export const ${name}Request: Equal<Ours.${name}Options, Stock.${name}Options> = true;`,
    );
    if (method === 'head' || status === 204 || status === 205) {
      const key = `'${status}'`;
      lines.push(
        `export const ${name}Responses: Equal<Omit<Ours.${name}Responses, ${key}>, Omit<Stock.${name}Responses, ${key}>> = true;`,
        `export const ${name}Void: Equal<Ours.${name}Responses[${key}], void> = true;`,
        `export const ${name}Unknown: Equal<Stock.${name}Responses[${key}], unknown> = true;`,
        `export const ${name}Response: Equal<Ours.${name}Response, void> = true;`,
        `export const ${name}StockResponse: Equal<Stock.${name}Response, unknown> = true;`,
      );
    } else {
      lines.push(
        `export const ${name}Responses: Equal<Ours.${name}Responses, Stock.${name}Responses> = true;`,
        `export const ${name}Response: Equal<Ours.${name}Response, Stock.${name}Response> = true;`,
      );
    }
  }
  return lines.join('\n') + '\n';
}

test.each(Object.keys(shapes))(
  'our client and stock Kubb type each operation alike: %s',
  async (shape) => {
    const source = await clientSourceOf(shapes[shape]() as Type[]);
    const at = path.join(dir, shape);
    await mkdir(at, { recursive: true });
    await generateClient({
      transport: 'fetch',
      ...source,
      outputFile: path.join(at, 'ours.ts'),
      hash: 'x',
    });
    await createKubb({
      root: at,
      input: source.document,
      adapter: adapterOas({ integerType: 'number', validate: false }),
      parsers: [parserTs()],
      output: { path: path.join(at, 'stock'), clean: true, format: false, lint: false },
      plugins: [pluginTs({ output: { path: 'types.ts' } })],
    }).build();
    await writeFile(path.join(at, 'checks.ts'), checks(source.descriptors));
    await writeFile(
      path.join(at, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          module: 'preserve',
          moduleResolution: 'bundler',
          target: 'esnext',
          lib: ['esnext', 'dom'],
          types: [],
        },
        files: ['checks.ts'],
      }),
    );

    const errors = await run(tsc, ['-p', at]).then(
      () => '',
      (error: unknown) => (error as { stdout: string }).stdout,
    );

    expect(errors).toBe('');
  },
  60_000,
);
