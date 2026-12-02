import { ServiceUnavailableException } from '@nestjs/common';

// The attempts each key has made, so a request fails as many times as it asks before it succeeds.
const attempts = new Map<string, number>();

/** Counts an attempt of `key`, failing with a `503` until it is past its first `failures`. */
export function attempt(key: string, failures: number): { attempts: number } {
  const made = (attempts.get(key) ?? 0) + 1;
  attempts.set(key, made);
  if (made <= failures) {
    throw new ServiceUnavailableException(`Attempt ${made} of ${key} fails`);
  }
  return { attempts: made };
}
