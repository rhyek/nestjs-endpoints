// The setup of each endpoint's class, which mounts it where the router that sets it up places it:
// having one is what tells an endpoint, in every copy of the package a process loads.

import type { Type } from '@nestjs/common';
import type { EndpointPlace } from './router-layout';
import { sharedState } from './shared-state';

const { setups } = sharedState;

/**
 * Mounts an endpoint at `place`, the place of the router setting it up; with none, outside any
 * router, where it is defined.
 */
export type EndpointSetup = (place: EndpointPlace | undefined) => void;

/** Records the setup of an endpoint's class, as `router.query()` and `router.mutation()` make it. */
export function setUpBy(cls: object, setup: EndpointSetup): void {
  setups.set(cls, setup);
}

/** The setup of an endpoint's class; none for any other value. */
export function setupOf(value: unknown): EndpointSetup | undefined {
  return typeof value === 'function' ? setups.get(value) : undefined;
}

/** Whether `value` is what a router's `query()` and `mutation()` return. */
export function isEndpoint(value: unknown): value is Type {
  return setupOf(value) !== undefined;
}
