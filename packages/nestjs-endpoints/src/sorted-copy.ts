/**
 * A copy of `value` with sorted keys and without `undefined` fields, for
 * comparing and hashing. Functions and regular expressions, which JSON drops,
 * become their source, so a change to a pattern or a callback is a change.
 */
export function sortedCopy(value: unknown): unknown {
  if (typeof value === 'function' || value instanceof RegExp) {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map(sortedCopy);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortedCopy(v)]),
    );
  }
  return value;
}
