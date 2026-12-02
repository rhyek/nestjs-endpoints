import { AsyncLocalStorage } from 'node:async_hooks';

/** What the ledger router's async interceptor runs the rest of a request in, when asked. */
export const scope = new AsyncLocalStorage<{ from: string }>();
