import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  createInstalledProject,
  filesIn,
  platformPackage,
  run,
  writeFiles,
} from './installed-project';
import type { Report } from './without-swagger/app';

const fixture = path.join(import.meta.dirname, 'without-swagger/app.ts');

// The routers and endpoints the app serves, written beside it as text: Node runs them as they
// are, stripping their types, and an import names its file.
const endpointSources = {
  'endpoints/router.ts': `import { router } from 'nestjs-endpoints';

export default router();
`,
  'endpoints/book.endpoint.ts': `import { z } from 'zod';
import router from './router.ts';

export default router.mutation({
  route: '/appointments/book',
  summary: 'Book an appointment',
  tags: ['calendar'],
  input: z.object({ taken: z.boolean() }),
  output: z
    .discriminatedUnion('result', [
      z.object({ result: z.literal('booked'), id: z.number() }),
      z.object({ result: z.literal('taken'), message: z.string() }),
    ])
    .meta({ description: 'Booked, or why not' }),
  handler: ({ input }) =>
    input.taken ? { result: 'taken', message: 'Taken' } : { result: 'booked', id: 7 },
});
`,
  'endpoints/orders/router.ts': `import router from '../router.ts';

export default router.subrouter({ namespace: 'orders', description: 'Orders' });
`,
  'endpoints/orders/create.endpoint.ts': `import { z } from 'zod';
import router from './router.ts';

export default router.mutation({
  route: 'create',
  input: z.object({ productId: z.string(), quantity: z.number().int().min(1) }),
  output: z.object({ id: z.number(), productId: z.string() }),
  handler: ({ input }) => ({ id: 1, productId: input.productId }),
});
`,
  'endpoints/orders/view.endpoint.ts': `import { z } from 'zod';
import router from './router.ts';

export default router.query({
  route: ':orderId/view',
  method: 'get',
  path: z.object({ orderId: z.coerce.number() }),
  query: z.object({ tags: z.array(z.string()).default([]) }),
  output: z.object({ id: z.number(), tags: z.array(z.string()) }),
  handler: ({ path, query }) => ({ id: path.orderId, tags: query.tags }),
});
`,
};

type Project = { directory: string; output: string };

async function createProject(swagger: 'absent' | 'installed' | 'broken'): Promise<Project> {
  const directory = await createInstalledProject('without-swagger-', swagger);
  await cp(fixture, path.join(directory, 'app.ts'));
  await writeFiles(directory, endpointSources);
  return { directory, output: path.join(directory, 'generated') };
}

/** Runs the app in `project`, and resolves to the report it prints. */
async function runApp({ directory, output }: Project): Promise<Report> {
  const { stdout } = await run(process.execPath, ['app.ts', output, await platformPackage()], {
    cwd: directory,
    timeout: 60_000,
  });
  return JSON.parse(stdout.trim().split('\n').at(-1)!);
}

/** Every file under `directory`, by its path under it. */
async function files(directory: string): Promise<Record<string, string>> {
  const read = (await filesIn(directory)).map(
    async (file) => [file, await readFile(path.join(directory, file), 'utf-8')] as const,
  );
  return Object.fromEntries(await Promise.all(read));
}

describe('an app that does not install @nestjs/swagger', () => {
  let without: Project;
  let withSwagger: Project;
  let report: Report;
  let reportWithSwagger: Report;

  beforeAll(async () => {
    [without, withSwagger] = await Promise.all([
      createProject('absent'),
      createProject('installed'),
    ]);
    [report, reportWithSwagger] = await Promise.all([runApp(without), runApp(withSwagger)]);
  }, 120_000);

  afterAll(async () => {
    // Either is missing when setting up failed.
    for (const project of [without, withSwagger]) {
      await rm(project?.directory ?? '', { recursive: true, force: true });
    }
  });

  test('the package cannot resolve @nestjs/swagger from that project', async () => {
    const resolve = (project: Project) =>
      run(
        process.execPath,
        ['--input-type=module', '-e', "import.meta.resolve('@nestjs/swagger')"],
        {
          cwd: path.join(project.directory, 'node_modules/nestjs-endpoints/dist'),
        },
      );

    await expect(resolve(without)).rejects.toThrow('ERR_MODULE_NOT_FOUND');
    await expect(resolve(withSwagger)).resolves.toBeDefined();
  });

  test('its endpoints validate requests and responses as they do with it installed', () => {
    const { openapi: _, ...served } = report;
    const { openapi: __, ...servedWithSwagger } = reportWithSwagger;

    expect(served).toEqual(servedWithSwagger);
    expect(served.create).toEqual({ status: 200, body: { id: 1, productId: 'sku_42' } });
    expect(served.invalid).toMatchObject({
      status: 400,
      body: { message: 'Validation failed', errors: [{ path: ['quantity'] }] },
    });
    expect(served.view).toEqual({ status: 200, body: { id: 12, tags: ['new'] } });
    expect(served.booked).toEqual({ status: 200, body: { result: 'booked', id: 7 } });
    expect(served.taken).toEqual({ status: 200, body: { result: 'taken', message: 'Taken' } });
  });

  test('ApiQueries() and ApiParams() leave a plain controller serving', () => {
    expect(report.legacy).toEqual({ status: 200, body: { legacy: true } });
  });

  test('setupCodegen() writes the client it writes with it installed', async () => {
    const client = await files(without.output);

    expect(Object.keys(client)).toContain('client.ts');
    expect(client).toEqual(await files(withSwagger.output));
  });

  test('with it installed, the document it builds has every endpoint and schema', () => {
    expect(report.openapi).toBeUndefined();
    expect(reportWithSwagger.openapi).toEqual({
      paths: ['/appointments/book', '/legacy/{id}', '/orders/create', '/orders/{orderId}/view'],
      legacyParameters: ['id', 'q'],
      missingSchemas: [],
    });
  });

  test('the package type-checks in that project, its own declarations included', async () => {
    await writeFile(
      path.join(without.directory, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: 'nodenext',
          target: 'es2023',
          strict: true,
          noEmit: true,
          skipLibCheck: false,
          // As the endpoint files import their routers, by the file Node runs.
          allowImportingTsExtensions: true,
          types: ['node'],
        },
        files: ['app.ts', ...Object.keys(endpointSources)],
      }),
    );

    // A failed check rejects with the compiler's errors, which it prints to stdout.
    const errors = await run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', '.'], {
      cwd: without.directory,
    }).then(
      () => '',
      (error: unknown) => (error as { stdout: string }).stdout,
    );

    expect(errors).toBe('');
  }, 60_000);

  test('an install of @nestjs/swagger that fails to load is an error, not a missing package', async () => {
    const broken = await createProject('broken');
    try {
      await expect(runApp(broken)).rejects.toThrow('a broken install');
    } finally {
      await rm(broken.directory, { recursive: true, force: true });
    }
  }, 60_000);
});
