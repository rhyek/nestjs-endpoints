import { expect, test } from 'vitest';
import { eachRef, escapePointerToken, refName, refTo, rewriteRefs, unalias } from './json-refs';

const ref = (name: string) => ({ $ref: refTo(name) });

/** The names of the components `value` refers to, in the order `eachRef` finds them. */
function refsOf(value: unknown): string[] {
  const names: string[] = [];
  eachRef(value, (name) => names.push(name));
  return names;
}

test('a name with "/" or "~" is escaped in its ref, and read back', () => {
  expect(refTo('a/b')).toBe('#/components/schemas/a~1b');
  expect(refTo('a~b')).toBe('#/components/schemas/a~0b');
  expect(refTo('~/~1')).toBe('#/components/schemas/~0~1~01');
  for (const name of ['Plain', 'a/b', 'a~b', '~1', '~0', '/~', '~/~1']) {
    expect(refName(refTo(name))).toBe(name);
  }
  expect(escapePointerToken('a/b~c')).toBe('a~1b~0c');
});

test('a ref to anything but a component names none', () => {
  expect(refName('#/components/responses/X')).toBeUndefined();
  expect(refName('https://example.com/schema')).toBeUndefined();
  expect(refsOf({ $ref: '#/$defs/X' })).toEqual([]);
});

test('eachRef finds the refs of schemas and of arrays of them, at any depth', () => {
  expect(
    refsOf([
      ref('a/b'),
      {
        type: 'object',
        properties: { x: { type: 'array', items: ref('c~d') } },
        additionalProperties: ref('E'),
      },
      { anyOf: [ref('F'), { allOf: [ref('G')] }] },
    ]),
  ).toEqual(['a/b', 'c~d', 'E', 'F', 'G']);
});

test("eachRef passes over data: a ref-shaped value in it isn't a ref", () => {
  const data = ref('Data');
  expect(
    refsOf({
      type: 'object',
      const: data,
      default: data,
      enum: [data],
      example: data,
      examples: [data],
      discriminator: { propertyName: 'kind', mapping: { a: refTo('Data') } },
      properties: { a: ref('A') },
    }),
  ).toEqual(['A']);
});

test('the names of properties are not keywords', () => {
  expect(
    refsOf({
      type: 'object',
      properties: {
        enum: ref('Enum'),
        default: ref('Default'),
        $ref: ref('Ref'),
      },
    }),
  ).toEqual(['Enum', 'Default', 'Ref']);
});

test('rewriteRefs points the refs it renames at the new names, escaped, in a copy', () => {
  const value = {
    a: [ref('a/b')],
    b: ref('Kept'),
    properties: { enum: ref('a/b') },
    default: ref('a/b'),
  };
  const copy = rewriteRefs(value, (name) => (name === 'a/b' ? 'a/bOutput' : undefined));
  expect(copy).toEqual({
    a: [{ $ref: '#/components/schemas/a~1bOutput' }],
    b: ref('Kept'),
    properties: { enum: { $ref: '#/components/schemas/a~1bOutput' } },
    default: ref('a/b'),
  });
  expect(copy.default).not.toBe(value.default);
  expect(value.a[0]).toEqual(ref('a/b'));
});

test('rewriteRefs keeps the order of keywords', () => {
  const copy = rewriteRefs({ description: 'd', $ref: refTo('X'), title: 't' }, () => 'Y');
  expect(Object.keys(copy)).toEqual(['description', '$ref', 'title']);
});

test('unalias follows refs to escaped names, its own keywords kept', () => {
  const named = {
    'a/b': ref('c~d'),
    'c~d': { type: 'string', description: 'target' },
  };
  expect(unalias({ ...ref('a/b'), description: 'own' }, named)).toEqual({
    type: 'string',
    description: 'own',
  });
  expect(unalias(ref('Missing'), named)).toEqual(ref('Missing'));
  const loop = { x: ref('y'), y: ref('x') };
  expect(unalias(ref('x'), loop)).toEqual(ref('x'));
});
