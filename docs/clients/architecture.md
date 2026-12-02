---
description: How a generated client is made - Zod schemas, zod-openapi, the OpenAPI document nestjs-endpoints builds from the client's endpoints, and Kubb with its OpenAPI adapter and plugins.
---

# Architecture

nestjs-endpoints builds an OpenAPI 3.1 document from a client's endpoints, and
[Kubb](https://kubb.dev) writes the client from it.

## The parts

| Part | What it does |
| --- | --- |
| [Zod](https://zod.dev) | An endpoint's `path`, `query`, `headers`, `input` and `output`, which validate its requests and responses |
| [zod-openapi](https://github.com/samchungy/zod-openapi) | Converts each schema to JSON Schema, with a component for each [`.meta({ id })`](https://zod.dev/metadata#meta) |
| nestjs-endpoints | Builds each client's document from what its endpoints declare, and writes the file you import around what Kubb writes |
| [`@kubb/adapter-oas`](https://kubb.dev/extensions/kubb-labs/adapter-oas) | Reads the document for Kubb |
| Kubb's plugins | Write the types ([`plugin-ts`](https://kubb.dev/extensions/kubb-labs/plugin-ts)), the request functions ([`plugin-fetch`](https://kubb.dev/extensions/kubb-labs/plugin-fetch) or [`plugin-axios`](https://kubb.dev/extensions/kubb-labs/plugin-axios)) and the hooks ([`plugin-react-query`](https://kubb.dev/extensions/kubb-labs/plugin-react-query)) |

## From an endpoint to a client

<ClientPipeline />

Your app's own document, if you build one with `@nestjs/swagger`, describes the same endpoints.
Where the two differ is on the [OpenAPI](./openapi.md#serving-it) page.
