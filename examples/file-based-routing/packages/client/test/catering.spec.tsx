import { useForm } from '@tanstack/react-form';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, expect, expectTypeOf, test, vi } from 'vitest';
import {
  ApiClientProvider,
  createApiClient,
  type ShopCateringBookInput,
} from '../src/generated/react-query-client';
import { schemaFormOptions } from '../src/schema-form-options';
import { Catering } from '../src/shop/Catering';

afterEach(cleanup);

const schema = createApiClient().shop.cateringBook.schemas.input;

test("the form's values are the body the operation sends", () => {
  const { result: form } = renderHook(() =>
    useForm(schemaFormOptions(schema, { email: '', date: '' })),
  );
  expectTypeOf(form.current.state.values).toEqualTypeOf<ShopCateringBookInput>();
  expectTypeOf(form.current.setFieldValue)
    .parameter(0)
    .toEqualTypeOf<'email' | 'date'>();

  // @ts-expect-error: a field the body does not have
  schemaFormOptions(schema, { email: '', date: '', guests: 4 });
  // @ts-expect-error: a value of the wrong type
  schemaFormOptions(schema, { email: 42, date: '' });
  // @ts-expect-error: a field the body requires, left out
  schemaFormOptions(schema, { email: '' });
});

function renderCatering() {
  const fetch = vi.fn(async (_request: Request) =>
    Response.json({ confirmed: true, for: 'chef@example.com', on: '2026-12-01' }),
  );
  const client = createApiClient({ baseURL: 'http://api.test', fetch });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ApiClientProvider client={client}>
        <Catering />
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  return { fetch, user: userEvent.setup() };
}

test('submitting sends the form as the body', async () => {
  const { fetch, user } = renderCatering();
  await user.type(screen.getByLabelText('Email'), 'chef@example.com');
  await user.type(screen.getByLabelText('Date'), '2026-12-01');
  await user.click(screen.getByRole('button', { name: 'Book' }));

  expect(
    await screen.findByText('Booked for chef@example.com on 2026-12-01'),
  ).toBeTruthy();
  expect(fetch).toHaveBeenCalledOnce();
  const [request] = fetch.mock.calls[0]!;
  expect(request.method).toBe('POST');
  expect(request.url).toBe('http://api.test/shop/catering/book');
  expect(await request.json()).toEqual({
    email: 'chef@example.com',
    date: '2026-12-01',
  });
});

test('values the schema refuses are never sent', async () => {
  const { fetch, user } = renderCatering();
  await user.type(screen.getByLabelText('Email'), 'not an email');
  // The date is left empty.
  await user.click(screen.getByRole('button', { name: 'Book' }));

  const problems = await screen.findAllByRole('alert');
  expect(problems.map((problem) => problem.textContent)).toEqual([
    'Invalid email address',
    'Invalid input',
  ]);
  expect(fetch).not.toHaveBeenCalled();
});
