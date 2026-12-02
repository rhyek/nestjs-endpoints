# nestjs-endpoints

A NestJS library for end-to-end type-safe HTTP APIs. Each endpoint is one file: Zod schemas for
its request and response, and a handler. Its route comes from where the file sits, and the
routers of its folders give it path parameters, providers, guards, middleware and interceptors.
The library validates what goes in and out, and generates typed fetch, axios and React Query
clients from the same schemas. It runs on NestJS controllers, on the Express, Fastify and
`node:http` adapters.

`README.md` is the overview. The documentation site, published at
[nestjs-endpoints.dev](https://nestjs-endpoints.dev), lives in `docs/`.

## Repository layout

| Path                                                | What it holds                                                                                                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/nestjs-endpoints`                         | The library, the only published package. `src/` holds the source and its unit specs, `src/codegen/` the OpenAPI document and client generation, `agent-skills/` the skill it ships for coding agents. |
| `packages/test/test-app-express`                    | The main test app: endpoint fixtures in `src/`, end-to-end specs in `test/`.                                                                                                  |
| `packages/test/test-app-fastify`, `test-app-node`   | The same app on the other two adapters. `scripts/test.sh` copies its `src/` and `test/` in; only `create-app.ts` is their own.                                                  |
| `packages/test/test-react-query-client`             | Specs for the generated React Query client.                                                                                                                                    |
| `packages/test/test-journey`                        | Dev journey tests: a new monorepo taken through a developer's first day.                                                                                                       |
| `examples/file-based-routing`                       | An example API and React client, installed as a workspace of its own.                                                                                                          |
| `benchmarks/`                                       | Throughput against plain NestJS controllers.                                                                                                                                   |
| `docs/`                                             | The documentation site (VitePress, with Twoslash).                                                                                                                             |
| `maintenance/scripts/agent-eval`                    | An eval of how well coding agents use the shipped skill.                                                                                                                       |
| `scripts/`                                          | Build, test, docs packaging and changelog scripts.                                                                                                                             |
| `synced-utils/`                                     | The shared oxlint and oxfmt configuration.                                                                                                                                     |

## Development

The Node.js and pnpm versions are pinned in `.tool-versions`. Install with `pnpm install` at the
root.

| Command                       | What it does                                                                                                                              |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `./scripts/build.sh`          | Builds the library with tsdown, unbundled: one `dist/*.js`, `.d.ts` and map per source file. It type-checks as it writes the declarations, so a type error fails the build. |
| `pnpm dev`                    | Watches the library and test-app-express.                                                                                                 |
| `pnpm test`                   | Builds, then runs every suite.                                                                                                            |
| `./scripts/test.sh <suite>…`  | Runs some suites, after a build: `unit`, `express`, `fastify`, `node`, `react-query`, `example`, `journey`.                               |
| `pnpm lint`, `pnpm format`    | oxlint and oxfmt (`lint:fix`, `format:check`). A pre-commit hook runs both on staged files, then every package's `typecheck`.             |
| `pnpm -r --if-present typecheck` | Type-checks every package. Each builds or generates what it needs first: the library builds, the test apps generate their clients.     |
| `pnpm docs:dev`               | Serves the documentation site.                                                                                                            |
| `pnpm bench`                  | Runs the benchmarks.                                                                                                                      |

**Editing the docs:** keep `pnpm docs:dev` running and let it re-render each edit. Never run
`pnpm build`, the docs build, the docs check or lint while docs are being edited: run them once,
when the docs work is declared done.

Releases are cut from `CHANGELOG.md`; see `RELEASING.md`.

## Writing tests

Every change ships with tests that cover it.

- **Unit specs** sit beside the code, in `packages/nestjs-endpoints/src/*.spec.ts`.
- **Type tests** are `*.spec-d.ts` files, with `expectTypeOf`. A change to anything the compiler
  infers or refuses comes with them; see `.claude/rules/type-tests.md`.
- **End-to-end specs** are written in `packages/test/test-app-express` only: fixtures in `src/`,
  specs in `test/*.e2e-spec.ts`. `scripts/test.sh` copies both into the Fastify and `node:http`
  apps, so every spec runs on all three adapters. `app.e2e-spec.ts` covers HTTP calls through
  supertest, `client.e2e-spec.ts` the generated axios client, and the other files are named for
  what they cover.
- **The React Query client:** add the code that uses the hooks in
  `packages/test/test-react-query-client/src`, and its specs in `test/`.
- **Dev journey tests** copy `packages/test/test-journey/assets/project` (a monorepo with an
  empty `nest new` API and a TanStack Router app) to a temporary folder, install the built
  library, and drive `nest start --watch`, `vite dev` and a headless browser through adding,
  changing and deleting endpoints. They never run `nestjs-endpoints generate`, which
  test-app-express covers.

Test files are `*.spec.ts` (`*.e2e-spec.ts` in the test apps), and each case is `test()`, not
`it()`.

## Conventions

- **Imports.** The library's sources import each other without an extension
  (`from './helpers'`), and the build writes `./helpers.js`. The test apps, benchmarks, examples
  and docs import with `.js`, as an app on Node ESM does.
- **TypeScript.** The repo builds and tests with TypeScript 7.1, and the library supports 6.0 and
  later: its source and published types use nothing newer. The docs site stays on TypeScript 6,
  which Twoslash needs.
- **Request parts** are always in the order path parameters, query, input: `params`, `query`,
  `input` on the server, path, query and body in the clients.
- **Public docs and the changelog** are written for the people who use the library, and the docs
  describe it as it is, with no history; see `.claude/rules/public-docs-audience.md`. A changelog
  entry is one sentence with a bold summary.
- **Commits** follow Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`). Pull
  requests are squash-merged.
