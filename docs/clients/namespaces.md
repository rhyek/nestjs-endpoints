---
description: Router namespaces nest operations in the generated clients, and a client's namespaces option limits it to part of the API.
---

# Namespaces

A namespace decides where an operation sits **in the generated client**. A router that declares
one puts its endpoints in a nested object named after it, so the client's shape follows that of
your routers.

::: code-group

```ts [shop/router.ts]
import rootRouter from '../router.js';

export default rootRouter.subrouter({ namespace: true });
```

```ts [shop/recipes/router.ts]
import shopRouter from '../router.js';

export default shopRouter.subrouter({ namespace: true });
```

:::

```ts
// the request function and its hook, side by side
await client.shop.recipes.create({ body: { name: 'Pizza' } });
const create = client.shop.recipes.useCreate();
```

Namespaces have no effect on URLs. Without any, every operation sits at the client's root under
its full name: `client.shopRecipesCreate()`.

## The `namespace` option

| Value | Meaning |
| --- | --- |
| Left out, or `false` | The router adds nothing. Its endpoints sit in its parent's namespace. |
| `true` | On a subrouter, the last segment of its `baseRoute` if it sets one, otherwise the name of its `router.ts`'s folder. On a router made with `router()`, the last segment of its `baseRoute`, or of the one [`register()`](../guide/routers.md#a-router-from-another-package) gives it; `root` for a router at `/`. |
| A string | That exact name. |

A folder with no `router.ts` is part of the URL but not of the namespace. Under a `shop`
router with a namespace, `shop/catering/book.endpoint.ts` serves `/shop/catering/book` and is
called as `client.shop.cateringBook()`.

A router's `description` becomes a comment on its namespace's object in the client.

## How names are derived

1. An operation's id is its URL in PascalCase, without the `:param` segments:
   `/shop/recipes/edit/:recipeId` is `ShopRecipesEdit`.
2. The request function is that id with a lowercase first letter, and the hook is `use` and the
   id: `shopRecipesEdit`, `useShopRecipesEdit`.
3. Inside a namespace, the namespace's own prefix is dropped: in `shop.recipes`, they are `edit`
   and `useEdit`.

| File, under namespaced `shop` and `recipes` routers | Client |
| --- | --- |
| `shop/homepage.endpoint.ts` | `client.shop.homepage()` |
| `shop/recipes/create.endpoint.ts` | `client.shop.recipes.create()` |
| `shop/recipes/edit/$recipeId.endpoint.ts` | `client.shop.recipes.edit({ path: { recipeId } })` |
| `shop/catering/book.endpoint.ts` | `client.shop.cateringBook()` |

**`interceptors` and `axios` are taken at the top of every client**, by its
[interceptors](./calls.md#interceptors) and the axios client's instance: a top-level namespace or
an operation outside any namespace with either name fails the client's generation.

**Give an endpoint file a name of its own in a namespaced folder.** A bare `endpoint.ts` in
`shop/recipes/` has the id `ShopRecipes`, which is the whole namespace, so it keeps its full name:
`client.shop.recipes.shopRecipes()`.

## A client per front end

One server can generate several clients, each limited to the top-level namespaces it needs:

```ts
NestjsEndpoints.forRoot({
  router,
  clients: () => {
    const generated = path.join(
      import.meta.dirname,
      '../generated',
    );
    return [
      // The whole API, for other back-end services.
      {
        type: 'axios',
        outputFile: path.join(generated, 'backend.ts'),
      },

      // One client per front end.
      {
        type: 'react-query',
        outputFile: path.join(generated, 'admin-client.tsx'),
        namespaces: ['auth', 'admin'],
      },
      {
        type: 'react-query',
        outputFile: path.join(generated, 'shop-client.tsx'),
        namespaces: ['auth', 'shop'],
      },
    ];
  },
});
```

A filtered client has only the operations in those namespaces, and only the types they use.
Operations outside any namespace are left out of it.
