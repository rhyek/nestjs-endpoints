---
name: nestjs-endpoints
description: Use in any project that uses nestjs-endpoints - a `package.json` that depends on `nestjs-endpoints`, files named `*.endpoint.ts` or `router.ts`, or code that imports from `nestjs-endpoints`. It builds HTTP APIs on NestJS, one file per endpoint (`router.query()` or `router.mutation()`, from the `router.ts` it imports), with Zod schemas, a URL that comes from where the file sits, and generated fetch, axios and React Query clients. Read it before you design or build an API, add, change, move or delete an endpoint or a router, change a URL or a path parameter, a request or response schema, an endpoint's providers, guards, interceptors or middleware, share something across a folder's endpoints (`context`, `subrouter()`), list a library's router (`externalRouters`), set up `NestjsEndpoints.forRoot`, declare, generate or call a client, build the OpenAPI document, or test an endpoint.
---

# nestjs-endpoints

This repo's HTTP APIs are built with nestjs-endpoints. Its docs are in this skill's folder,
which is the installed package's own, so they are the docs of the version in `node_modules`:
`docs/llms.txt` is an index with one line per page, and each page is Markdown beside it.

**Read them now, before you act:**

1. [`docs/llms.txt`](docs/llms.txt), the index.
2. [`docs/ai/playbook.md`](docs/ai/playbook.md), the agent playbook: how to write endpoints
   here, the rules, and a recipe for each task.
3. [`docs/guide/architecture.md`](docs/guide/architecture.md), before you design an API or add
   more than one endpoint.
4. The page the playbook names for your task. The index's paths are relative to `docs/`.

**In a repo with several APIs**, find the `node_modules/nestjs-endpoints` nearest the API you
are working on: in its directory, or else in the nearest folder above it that has one. Where it
holds `agent-skills/nestjs-endpoints/docs/llms.txt`, read that file and the pages beside it in
place of this folder's: they are the docs of the version that API installed.

Nothing loads these files for you: open each one, or you have not seen it.
