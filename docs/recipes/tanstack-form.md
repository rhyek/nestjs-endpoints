---
description: Build a TanStack Form from an operation's request schema - its values typed as the body, checked by the endpoint's own rules, and sent through the mutation.
---

# Forms with TanStack Form

Each operation of the [React Query client](../clients/react-query.md) carries its body as JSON
Schema, in [`schemas.input`](../clients/react-query.md#request-schemas). With
[Zod](https://zod.dev), that schema is a
[TanStack Form](https://tanstack.com/form/latest/docs/framework/react/quick-start) validator,
and it types the form's values as the operation's body.

Install both in the React app:

::: code-group

```bash [npm]
npm install @tanstack/react-form zod
```

```bash [pnpm]
pnpm add @tanstack/react-form zod
```

```bash [yarn]
yarn add @tanstack/react-form zod
```

:::

## Form options from a schema

One helper turns a request schema into the form's options, with TanStack Form's
[`formOptions()`](https://tanstack.com/form/latest/docs/reference/functions/formOptions):

```ts twoslash
// schema-form-options.ts
import { formOptions } from '@tanstack/react-form';
import { z } from 'zod';
import type { RequestSchema } from './generated/react-query-client.js';

/**
 * TanStack Form options from a request schema of the generated
 * client: the form's values have the type the schema describes,
 * and the schema checks them before they are sent.
 */
export function schemaFormOptions<T>(
  schema: RequestSchema<T>,
  defaultValues: NoInfer<T>,
) {
  return formOptions({
    defaultValues,
    validators: {
      onChange: z.fromJSONSchema(schema) as z.ZodType<T, T>,
    },
  });
}
```

- **[`z.fromJSONSchema()`](https://zod.dev/json-schema)** builds a Zod schema from the JSON
  Schema. Zod marks it experimental: use Zod 4.6 or later.
- **The cast gives the validator the type** that `RequestSchema<T>` carries, and
  [`NoInfer`](https://www.typescriptlang.org/docs/handbook/utility-types.html#noinfertype)
  lets only the schema decide `T`, so the default values are checked against it.

## The form

Spread the options into
[`useForm()`](https://tanstack.com/form/latest/docs/framework/react/reference/functions/useForm),
and send the values through the operation's mutation:

```tsx twoslash
// @filename: schema-form-options.ts
import { formOptions } from '@tanstack/react-form';
import { z } from 'zod';
import type { RequestSchema } from './generated/react-query-client.js';
export function schemaFormOptions<T>(
  schema: RequestSchema<T>,
  defaultValues: NoInfer<T>,
) {
  return formOptions({
    defaultValues,
    validators: {
      onChange: z.fromJSONSchema(schema) as z.ZodType<T, T>,
    },
  });
}
// @filename: order-form.tsx
// ---cut---
import { useForm } from '@tanstack/react-form';
import { useApiClient } from './generated/react-query-client.js';
import { schemaFormOptions } from './schema-form-options.js';

export function OrderForm() {
  const client = useApiClient();
  const create = client.orders.useCreate();
  const form = useForm({
    ...schemaFormOptions(client.orders.create.schemas.input, {
      productId: '',
      quantity: 1,
    }),
    onSubmit: ({ value }) => create.mutateAsync({ body: value }),
    //            ^?
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="productId">
        {(field) => (
          <input
            value={field.state.value}
            onChange={(e) =>
              field.handleChange(e.target.value)
            }
          />
        )}
      </form.Field>
      <form.Field name="quantity">
        {(field) => (
          <input
            type="number"
            value={field.state.value}
            onChange={(e) =>
              field.handleChange(e.target.valueAsNumber)
            }
          />
        )}
      </form.Field>
      <button type="submit">Place order</button>
    </form>
  );
}
```

`value` is the operation's body, so it is sent as it is. What JSON Schema can't hold, such as a
[`.refine()`](https://zod.dev/api#refinements), is checked only by the endpoint, which
validates every request with its own Zod schema.

## Mistakes fail to compile

The form's values have the body's type, so a field the body doesn't have, or a value of the
wrong type, is a compile error:

```tsx twoslash
// @errors: 2353 2322
// @filename: schema-form-options.ts
import { formOptions } from '@tanstack/react-form';
import { z } from 'zod';
import type { RequestSchema } from './generated/react-query-client.js';
export function schemaFormOptions<T>(
  schema: RequestSchema<T>,
  defaultValues: NoInfer<T>,
) {
  return formOptions({
    defaultValues,
    validators: {
      onChange: z.fromJSONSchema(schema) as z.ZodType<T, T>,
    },
  });
}
// @filename: mistakes.tsx
import { useApiClient } from './generated/react-query-client.js';
import { schemaFormOptions } from './schema-form-options.js';
const client = useApiClient();
// ---cut---
const schema = client.orders.create.schemas.input;

schemaFormOptions(schema, { productId: 'sku_42', qty: 2 });
schemaFormOptions(schema, { productId: 'sku_42', quantity: '2' });
```

The same holds inside the form: [`<form.Field>`](https://tanstack.com/form/latest/docs/framework/react/guides/basic-concepts)
takes only the body's field names, and `field.handleChange()` only its field's type.

The [file-based-routing example](https://github.com/rhyek/nestjs-endpoints/tree/main/examples/file-based-routing)
builds its catering form this way, with a test that fills it in and checks the request it sends.
