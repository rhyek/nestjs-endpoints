import React from 'react';
import {
  useApiClient,
  type UsernameCheckOutput,
} from '../../test-app-express/generated/react-query-client';

/** What the page says for each kind of result: one branch per kind. */
export function describeUsername(data: UsernameCheckOutput): string {
  switch (data.result) {
    case 'available':
      return 'Available';
    case 'taken':
      return `Taken, try ${data.suggestion}`;
    default:
      return data satisfies never;
  }
}

export function UsernamePage({ name }: { name: string }) {
  const api = useApiClient();
  const check = api.useUsernameCheck({ body: { name } }, { query: { retry: false } });

  return (
    <div>
      {/* Every kind of result is a success: it arrives in `data`, never in `error`. */}
      {check.data && <p data-testid="username">{describeUsername(check.data)}</p>}
      {check.isError && <p data-testid="username-error">Error: {check.error.status}</p>}
    </div>
  );
}
