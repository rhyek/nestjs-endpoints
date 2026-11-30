# nestjs-endpoints

One or more of this repo's HTTP APIs are built with nestjs-endpoints. It covers their
endpoints (`*.endpoint.ts`), routers (`router.ts`), Zod schemas, and the fetch, axios and React
Query clients generated from them.

- An endpoint file imports the router of its folder, the nearest `router.ts` at or above it
  (`import router from './router.js'`, or `'../router.js'` when its own folder has none), and
  default-exports `router.query({...})` (a read) or `router.mutation({...})` (a write).
- A router file in a folder under another router's imports its parent, the nearest `router.ts`
  above its own folder, and default-exports that router's `subrouter({...})`.
- The app's root is a `router({...})` in `src/endpoints/router.ts`, which the app module imports
  and gives to `NestjsEndpoints.forRoot({ router })`.

Before you add, change, move or test an endpoint or a router, or generate or call a client, read
the docs of the version the API you are working on installed. From that API's directory (the
repo's root, when it has one API), find them with
`node -p "require.resolve('nestjs-endpoints/docs/llms.txt')"`, and read the file it prints, then
the agent playbook it starts with, then the page it names for the task. If the command finds
nothing, read https://nestjs-endpoints.dev/llms.txt, which describes the latest release.
