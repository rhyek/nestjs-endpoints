/** What the ledger tree's async interceptor did, in order. */
export const flow: string[] = [];

/** What each was given as its `context`, in order. */
export const given: Record<string, unknown>[] = [];

/** The routers whose NestJS middleware ran, in order. */
export const nest: string[] = [];

/** The request the ledger router's async interceptor was last given. */
export const last: { request?: unknown } = {};

export function forget() {
  flow.length = 0;
  given.length = 0;
  nest.length = 0;
  last.request = undefined;
}
