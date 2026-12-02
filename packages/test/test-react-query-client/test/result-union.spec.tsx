import { render, screen } from '@testing-library/react';
import React from 'react';
import {
  useApiClient,
  type UsernameCheckOutput,
} from '../../test-app-express/generated/react-query-client';
import { App } from '../src/App';
import { UsernamePage } from '../src/UsernamePage';

// How long a test waits for what the app answers to show: Testing Library's and Vitest's default.
const WAIT = { timeout: 1_000 };

describe('a result union, through a query hook', () => {
  test("the hook's data is the union, which narrows on its discriminant", () => {
    function Typed() {
      const api = useApiClient();
      const check = api.useUsernameCheck({ body: { name: 'ada' } });
      expectTypeOf(check.data).toEqualTypeOf<UsernameCheckOutput | undefined>();
      if (check.data?.result === 'taken') {
        expectTypeOf(check.data).toEqualTypeOf<{ result: 'taken'; suggestion: string }>();
      }
      if (check.data?.result === 'available') {
        expectTypeOf(check.data).toEqualTypeOf<{ result: 'available' }>();
      }
      return null;
    }
    expect(Typed).toBeTypeOf('function');
  });

  test('each kind of result is a success, shown in its own branch', async () => {
    render(
      <App>
        <UsernamePage name="ada" />
        <UsernamePage name="admin" />
      </App>,
    );
    await vitest.waitFor(() => {
      const shown = screen.getAllByTestId('username').map((node) => node.textContent);
      expect(shown).toEqual(['Available', 'Taken, try admin-5']);
    }, WAIT);
    expect(screen.queryByTestId('username-error')).not.toBeInTheDocument();
  });
});
