import { useForm, type AnyFieldMeta } from '@tanstack/react-form';
import React from 'react';
import { useApiClient } from '../generated/react-query-client';
import { schemaFormOptions } from '../schema-form-options';

export function Catering() {
  // `shop/catering/book.endpoint.ts` has no catering/router.ts,
  // so `catering` contributes to the URL only. The operation lives on the
  // parent shop bucket: `client.shop.cateringBook`, and its hook
  // `client.shop.useCateringBook()`.
  const client = useApiClient();
  const book = client.shop.useCateringBook();
  // The form's values are the endpoint's input, checked by its schema.
  const form = useForm({
    ...schemaFormOptions(client.shop.cateringBook.schemas.input, {
      email: '',
      date: '',
    }),
    onSubmit: ({ value }) => book.mutateAsync({ body: value }),
  });

  return (
    <section>
      <h2>Catering</h2>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Field name="email">
          {(field) => (
            <label>
              Email
              <input
                type="email"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
              />
              <FieldError meta={field.state.meta} />
            </label>
          )}
        </form.Field>
        <form.Field name="date">
          {(field) => (
            <label>
              Date
              <input
                type="date"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
              />
              <FieldError meta={field.state.meta} />
            </label>
          )}
        </form.Field>
        <button type="submit" disabled={book.isPending}>
          Book
        </button>
      </form>
      {book.data && (
        <p>
          Booked for {book.data.for} on {book.data.on}
        </p>
      )}
    </section>
  );
}

// A field's first problem, once the field is touched: typed in, or submitted.
function FieldError({ meta }: { meta: AnyFieldMeta }) {
  if (!meta.isTouched || meta.isValid) {
    return null;
  }
  return <em role="alert">{meta.errors[0]?.message}</em>;
}
