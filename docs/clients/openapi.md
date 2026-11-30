---
description: The OpenAPI document your app builds of its endpoints with @nestjs/swagger, and the one nestjs-endpoints builds for each generated client.
---

# OpenAPI

Every endpoint carries what [`@nestjs/swagger`](https://docs.nestjs.com/openapi/introduction)
reads to build an OpenAPI document: its operation, its parameters, its body and its response,
with a component for every schema they name. The [generated clients](./codegen.md) need neither
`@nestjs/swagger` nor a document of your app's: nestjs-endpoints builds an OpenAPI 3.1 document
from each client's endpoints and generates the client from it. See
[Architecture](./architecture.md).

## Serving it

An app that serves a document builds it as any NestJS app does, with `@nestjs/swagger`
installed: it is an optional peer, and without it endpoints carry no OpenAPI metadata. Its
<Endpoint>endpoints</Endpoint> are in it beside your
[`@Controller()`](https://docs.nestjs.com/controllers#routing) classes. Built with OpenAPI 3.1 and
the default [document options](https://docs.nestjs.com/openapi/introduction#document-options), it
has the operations and schemas of the clients' documents, but for
[what `@nestjs/swagger` rewrites](#what-nestjs-swagger-rewrites) and what
[your own decorators](#your-own-decorators) add. A client has one operation per endpoint, at its
first URI version. An option that changes the document, such as `ignoreGlobalPrefix`, `include`
or `operationIdFactory`, changes the served one alone:

```ts
// src/main.ts
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const config = new DocumentBuilder()
    .setTitle('Shop API')
    .setOpenAPIVersion('3.1.1')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  await app.listen(3000);
}
void bootstrap();
```

- **Set the version to 3.1**, as the endpoints' schemas are.
- **A [`standardSchemaConverter`](https://docs.nestjs.com/openapi/introduction#supplying-a-converter) of your own** passed to [`createDocument`](https://docs.nestjs.com/openapi/introduction#bootstrap) must return `undefined`
  for the endpoints' schemas, whose vendor is `nestjs-endpoints`.

## What an endpoint contributes

| In the document | From |
| --- | --- |
| The operation's id | Its URL in PascalCase, without `:param` segments: `UserCreate` |
| Its path parameters | One per `:param` of its URL, typed by the property of `path` of that name, and a string when `path` doesn't have one |
| Its search parameters | One per property of `query` |
| Its header parameters | One per property of `headers`, required as its schema says |
| Its request body | `input`, as the component `UserCreateInput` |
| Its response | `output`, as the `UserCreateOutput` of the response of its success status: `200`, or the one an [`HttpCode()`](https://docs.nestjs.com/controllers#status-code) among its `decorators` sets. A [result union](../guide/result-unions.md) is a `oneOf` |
| Its summary, description and tags | `summary`, `description`, and `tags` added to one tag from its router |

A parameter, the body and the response are each described by their schema's
[`.meta({ description })`](https://zod.dev/metadata#meta), and the operation by the endpoint's
`summary` and `description`: see [Descriptions](../guide/endpoints.md#descriptions).

The router's tag is its [namespace](./namespaces.md), joined with `/`, such as `shop/recipes`.
Without a namespace it is the URL up to the last segment, without `:param` segments:
`/recipes/1/view` is tagged `recipes`.

A schema with a `.meta({ id })` is a component under that id. See
[Transforms in output schemas](../guide/responses.md#transforms-in-output-schemas) for an
`output` that uses [`.transform()`](https://zod.dev/api#transform).

## What `@nestjs/swagger` rewrites

`@nestjs/swagger` rewrites two JSON Schema keywords as it builds your app's document. A client's
document keeps them as the endpoint's schemas have them:

- **`const` is a one-value `enum`.** [`z.literal('card')`](https://zod.dev/api#literals) is `enum: ['card']`; the client types
  it `'card'`.
- **`examples` is its first `example`.** Of `.meta({ examples: ['Ada', 'Grace'] })`, your app's
  document has `Ada` alone, and the doc comment of the client's type has both.

## Your own decorators

An endpoint's [`decorators`](../reference/endpoint.md#options) can add to its operation in the
app's document with `@nestjs/swagger`'s own decorators: other responses, parameters and headers,
security requirements and extensions:

```ts
decorators: [
  ApiResponse({ status: 401, description: 'Signed out' }),
  ApiBearerAuth(),
],
```

A decorator that documents what the endpoint declares, such as an `ApiOperation()` or a response
of its success status, changes it in the app's document, and an
[`ApiExcludeEndpoint()`](https://docs.nestjs.com/openapi/decorators) leaves the endpoint out of it.

The generated clients have only what the endpoint declares, and none of what its decorators add
or change: a client sends a header or credentials a decorator documents through the client's
`headers` or an [interceptor](./calls.md#interceptors).

## Your own generator

Most endpoints are `POST`s, so the HTTP method doesn't say which are reads. For a generator run
against the document, such as Kubb or orval, each operation carries two extensions:

| Extension | Value |
| --- | --- |
| `x-endpoint-kind` | `query` for a `router.query()`, `mutation` for a `router.mutation()` |
| `x-namespace` | The operation's namespace, when it has one |
