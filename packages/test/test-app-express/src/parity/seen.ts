/** What the parity router's async interceptor was given as its `context`, for each request. */
export const functioned: Record<string, unknown>[] = [];

/** What the endpoint's handler was given of the same keys, for each request. */
export const handled: Record<string, unknown>[] = [];

export function forget() {
  functioned.length = 0;
  handled.length = 0;
}
