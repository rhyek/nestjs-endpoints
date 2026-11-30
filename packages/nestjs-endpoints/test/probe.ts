// What the files of a spec's router tree read and record: the options the spec gave each of them,
// and what they record as they load and run, which a spec that built its endpoints in its own file
// would have captured in a closure.

/** The calls the tree's files record, in order, and the values they keep by name. */
export const probe = { calls: [] as string[], values: new Map<string, unknown>() };

/** Empties the probe, for the next test. */
export function resetProbe(): void {
  probe.calls.length = 0;
  probe.values.clear();
}

/**
 * The options a spec gave each file `tree()` writes for it, by the file's path: what it passes to
 * `router()`, `subrouter()`, `query()` or `mutation()`. Never emptied: each tree's paths are new.
 */
export const options = new Map<string, unknown>();
