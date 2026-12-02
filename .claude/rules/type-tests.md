---
paths:
  - "packages/nestjs-endpoints/src/**"
  - "packages/nestjs-endpoints/test/**"
  - "packages/test/**"
---

# Type tests — every change to what the compiler infers or refuses

**A feature, a fix or a change that touches a type a user writes against comes with type tests in
the same change, beside its runtime tests.** What the compiler infers in a handler and what it
refuses in an option is most of what nestjs-endpoints sells. A regression there doesn't fail at
runtime: an inferred `any` or a widened literal compiles everywhere, so only an explicit
assertion catches it.

That covers the options of `router()`, `subrouter()`, `query()`, `mutation()` and `forRoot()`; a
handler's argument and result; `this` in handlers, hooks and methods; `invoke()`; every exported
type; and the generated clients' types and hooks.

## What to assert

- **What is inferred, exactly:** `expectTypeOf(x).toEqualTypeOf<T>()`, never `toExtend` for an
  inferred type, since `any` extends everything. Where a type could leak `any`, add
  `.not.toBeAny()`.
- **What is refused, with its allowed twin:** `expectTypeOf<Bad>().not.toExtend<Option>()` next to
  `expectTypeOf<Good>().toExtend<Option>()`, so the assertion can't pass because `Option` is
  `never` or takes nothing.
- **What is absent:** `.not.toHaveProperty('key')` for a part of the handler's argument, or a member
  of `this`, that must not be there.
- **Schemas whose input and output types differ** (`.transform()`, `.default()`) wherever a test
  checks which side of a schema a type takes. With `z.string()`, `z.input` and `z.output` are the
  same type, and swapping them passes every test.

## How

- **Never `@ts-expect-error` or `@ts-ignore`.** A directive passes on any error on its line, the
  wrong one included. Assert the option's type instead, and give the runtime half the refused
  value `as never`.
- **Get the exact option type with an instantiation expression:**
  `Parameters<typeof root.query<{ clock: typeof Clock }>>[0]['inject']`, or
  `EndpointRouterOptions<…>` for a router. `Parameters<typeof root.query>[0]` instantiates every
  generic with its constraint, and a key check against that index signature passes for any key.
- **A call that must compile is an assertion only for what only compiling shows**, such as a
  handler's literal kept literal. Don't compare an endpoint's `InstanceType<…>['handler']` with the
  option's handler type: that's the class's declared type, the same whatever the call inferred.
- **`toBeCallableWith` doesn't check generic functions.** Assert on `Parameters<…>` instead.
- **A type a type can't refuse isn't a type test.** An object type with an extra key extends the
  type without it. Refusing an extra key is an excess-property check on a literal, which only a
  call shows.

## Where

- **`packages/nestjs-endpoints/src/*.spec-d.ts`** for the library's types alone. Vitest runs the
  type checker on them, and the build and the package leave them out.
- **Beside the runtime check, in the `.spec.ts`**, when a test checks both what the compiler
  refuses and what startup does with the value given anyway.
- **`packages/test/test-app-express`** for what an app infers from the built declarations, and
  `test/codegen-types.e2e-spec.ts` for the generated types against the endpoints' Zod schemas.
  `typecheck` checks them.
- **`packages/test/test-react-query-client/test`** for the hooks' types, in a component that is
  never rendered.

## Check that each one can fail

**Run `node scripts/flip-type-assertions.ts <file>...` on every file whose type assertions you
added or changed, and fix each one it reports.** It flips each assertion on the lines changed since
HEAD (`.toX` ⇄ `.not.toX`), one at a time, runs the type check of that file's project, and restores
the file. A flipped assertion must fail the check: one that passes both ways asserts nothing, and
the script exits with 1. `--all` flips every assertion in the files. It takes about a second per
assertion.

A flip doesn't catch an assertion that compares a type with itself, such as the class's handler
type above. For a type in the library's source, also swap the part under test (`z.input` for
`z.output`, a key removed) and check that a new assertion fails.
