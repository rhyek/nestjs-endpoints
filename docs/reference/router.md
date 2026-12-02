---
description: Every option of router(), a router's subrouter() and NestjsEndpoints.forRoot(), and what they return.
---

# Router options

## `router()` {#router}

```ts
// src/endpoints/router.ts
import { router } from 'nestjs-endpoints';

export default router({ /* options */ });
```

Makes the top of a router tree: the app's [root router](../guide/routers.md#the-root-router), or
a library's.
Its folder is its file's.

It returns a promise of a NestJS dynamic module. Default-export it from its `router.ts`, and
give it to `NestjsEndpoints.forRoot({ router })`, to a module's `imports`, or to another
router's `externalRouters`.

The returned router also has:

| Property | |
| --- | --- |
| `query()`, `mutation()` | Build an [endpoint](./endpoint.md) of the router, which receives its [context](../guide/routers.md#router-context). |
| `subrouter()` | Makes a [subrouter](../guide/routers.md#subrouters), for a `router.ts` in a folder under this one's: a router that has this one's context, `providers`, `imports`, middleware, guards and interceptors. It takes the same [options](#options) but `expects`, and returns a router too. |
| `register()` | The router as another lists it in `externalRouters`, with a [`baseRoute`](../guide/routers.md#a-router-from-another-package) in place of its own: `register({ baseRoute })`. |

## `NestjsEndpoints.forRoot()` {#nestjsendpoints-forroot}

```ts
import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './endpoints/router.js';

@Module({
  imports: [NestjsEndpoints.forRoot({ router })],
})
export class AppModule {}
```

Sets the library up for an app. Call it once, in the app's root module.

| Option | Type | |
| --- | --- | --- |
| `router` | a router made with `router()` | The app's root router, imported from its file. An app made only of routers its modules import can leave `router` out. |
| `watch` | `boolean` | Whether the app watches its endpoint folders, so that [`node --watch`](https://nodejs.org/api/cli.html#--watch) restarts it when an endpoint file is added or removed. [`nest start --watch`](https://docs.nestjs.com/cli/usages#nest-start) restarts by itself. Defaults to `false`. See [Development](../guide/development.md#with-node-and-a-typescript-loader). |
| `clients` | a list of [clients](../clients/codegen.md#set-it-up), or a function that returns one | The clients generated from the app's endpoints. |
| `generateClientsOnStart` | `boolean` | Whether the app writes its `clients` once it listens. Defaults to on when `NODE_ENV` is `development` or not set, and off otherwise. See [When they are written](../clients/codegen.md#when-they-are-written). [`nestjs-endpoints generate`](../clients/codegen.md#the-command) writes them either way. |
| `warnOfUnservedEndpoints` | `boolean` | Whether the app warns, as it starts, of an endpoint file that no router of the app serves, such as one outside the folder of the router it is built with. It looks in the folder of the module that calls `forRoot()`, and the folders below it. Defaults to on when `NODE_ENV` is `development` or not set, and off otherwise. |

`forRoot()` returns a promise of a NestJS dynamic module, which imports the root router.

## Options

What `router()` and `subrouter()` take.

| Option | Type | |
| --- | --- | --- |
| `baseRoute` | `string` | The URL prefix of everything the router owns: on a subrouter too, the whole prefix, not joined under its parent's. When left out, `/` for a router made with `router()`, and its folder's path under its parent's for a subrouter, where a `$param` folder is a [path parameter](../guide/file-based-routing.md#path-parameters). |
| `namespace` | `boolean \| string` | The router's [namespace](../clients/namespaces.md) in the generated clients. It does not affect URLs. |
| `description` | `string` | Documents the router's namespace: a comment on it in the generated clients. |
| `middleware` | array of [`NestMiddleware`](https://docs.nestjs.com/middleware) classes and functions | Middleware for every endpoint under the router. Its last entry may be `{ exclude: string[] }`, with paths relative to `baseRoute`. |
| `interceptors` | array of interceptor classes or instances, and [async interceptors](../guide/async-interceptors.md) | Interceptors for every endpoint under the router, in the order it lists them: one instance of each class, made with the router's providers and imports. See [Router scope](../guide/router-scope.md#instances). An async interceptor, `async ({ context, req, res, next })`, is a function: type one written apart with `AsyncInterceptor<Context>`, and its `req` and `res` by declaring the app's application type in [`Register`](../guide/async-interceptors.md#typing). |
| `guards` | array of guard classes or instances | Guards for every endpoint under the router, as `interceptors`. |
| `context` | `{ path, inject, injectOnRequest }`, each optional | What every endpoint under the router receives, in its subrouters' folders too, under what each declares itself. See [Router context](../guide/routers.md#router-context). |
| `context.path` | a plain [`z.object()`](https://zod.dev/api#objects) | [Path parameters](../guide/routers.md#router-context) of those endpoints. Each key is a `:param` in every one of their URLs. |
| `context.inject` | object of provider classes or `decorated<T>()` | Providers for those endpoints, as the [endpoint option](./endpoint.md#options) of the same name. |
| `context.injectOnRequest` | object of `decorated<T>()` | Per-request values for those endpoints, as the endpoint option of the same name. |
| `inject` | object of provider classes or `decorated<T>()` | Providers for the router's own instance: on [`this`](./endpoint.md#this) in its `lifecycle` hooks, `methods` and the getters of its `properties`. Its endpoints and the routers under it don't get them. |
| `externalRouters` | array of routers, each as it is or as its `register()` returns it | Routers from other packages, as those [a library exports](../guide/routers.md#a-router-from-another-package), under this one. Each has what a subrouter of this router has. Not for routers of the same package, which are subrouters. |
| `expects` | object of `given<T>()` | On `router()`: the names the router's endpoints are given by the router that [lists it](../guide/routers.md#a-router-from-another-package) in `externalRouters`. |
| `imports`, `providers` | as in [`@Module()`](https://docs.nestjs.com/modules) | The router's own, which its [subrouters](../guide/router-scope.md#context) have too. |
| `properties`, `methods` | as the [endpoint options](./endpoint.md#options) of the same names | Properties and methods of the router's instance, read from `this`. They are the router's own: its endpoints and the routers under it do not have them. |
| `lifecycle` | object of functions: `onModuleInit`, `onApplicationBootstrap`, `onModuleDestroy`, `beforeApplicationShutdown`, `onApplicationShutdown` | [Lifecycle hooks](https://docs.nestjs.com/fundamentals/lifecycle-events), called as a module's are, [before those of what is under the router](../guide/router-scope.md#lifecycle) at startup and after them at shutdown. Written as a method, a hook has on [`this`](./endpoint.md#this) what the router's own `inject` gives, with its `properties` and `methods`. |

How a router finds endpoint files and builds their URLs is in
[File-based routing](../guide/file-based-routing.md), and how it finds subrouters in
[Routers](../guide/routers.md#subrouters).
