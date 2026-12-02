import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Module } from '@nestjs/common';
import { ApplicationConfig, ModulesContainer, NestFactory } from '@nestjs/core';
import { shapes } from '../../test/endpoint-shapes';
import { generateClients } from './clients';

// The types a client prints for each shape of schema an endpoint can have, from real endpoints
// through the whole pipeline: the client's own document, and Kubb's plugins.

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'nestjs-endpoints-client-types-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

/**
 * The `types.ts` of a fetch client of an app that serves `endpoints`, created in preview mode as
 * `nestjs-endpoints generate` creates it.
 */
async function typesOf(endpoints: () => unknown[]): Promise<string> {
  @Module({ controllers: endpoints() as never })
  class AppModule {}
  const context = await NestFactory.createApplicationContext(AppModule, {
    preview: true,
    logger: false,
  });
  try {
    const app = { modules: context.get(ModulesContainer), config: context.get(ApplicationConfig) };
    const outputFile = path.join(await mkdtemp(path.join(dir, 'client-')), 'client.ts');
    await generateClients(app, [{ type: 'fetch', outputFile }], { force: true, by: 'the spec' });
    return await readFile(path.join(path.dirname(outputFile), 'client', 'types.ts'), 'utf8');
  } finally {
    await context.close();
  }
}

/** Every declaration in `expected` is one of `types`, whole. */
function expectDeclarations(types: string, expected: string[]) {
  const declarations = types.split('\n\n');
  for (const declaration of expected) {
    expect(declarations).toContain(declaration);
  }
}

describe('a client prints', () => {
  test('a tuple, and one with a rest', async () => {
    expectDeclarations(await typesOf(shapes.tuple), [
      `export type TupleInput = {
  pair: [string, number];
  rest: [string, ...number[]];
}`,
      `export type TupleOutput = [string, number]`,
    ]);
  });

  test('a recursive schema with an id', async () => {
    expectDeclarations(await typesOf(shapes.recursiveLazyId), [
      `export type Tree = Schema0`,
      `export type TreeInput = Tree`,
      `export type Schema0 = {
  name: string;
  children?: Tree[];
}`,
      `export type TreeOutput = Tree`,
    ]);
  });

  test('a recursive schema through a getter', async () => {
    expectDeclarations(await typesOf(shapes.recursiveGetter), [
      `export type Schema0 = {
  name: string;
  children: Schema0;
}[]`,
      `export type CategoryInput = {
  name: string;
  children: Schema0;
}`,
      `export type CategoryOutput = {
  name: string;
  children: Schema0;
}`,
    ]);
  });

  test('a body without its readOnly keys and a response without its writeOnly ones are types of their own', async () => {
    expectDeclarations(await typesOf(shapes.readWriteOnlyInline), [
      `export type RwInput = {
  readonly id: number;
  name: string;
  secret: string;
}`,
      `export type RwOutput = {
  readonly id: number;
  name: string;
  secret: string;
}`,
      `export type RwResponseBody = Omit<NonNullable<RwOutput>, 'secret'>`,
      `export type RwRequestBody = Omit<NonNullable<RwInput>, 'id'>`,
    ]);
  });

  test("an endpoint's own schema that is a shared one is an alias of it, as Kubb reads it", async () => {
    expectDeclarations(await typesOf(shapes.readWriteOnlySharedId), [
      `export const accountRoleEnum = {
  admin: 'admin',
  user: 'user',
} as const;`,
      `export type AccountRoleEnumKey = (typeof accountRoleEnum)[keyof typeof accountRoleEnum]`,
      `export type Account = {
  readonly id: number;
  password: string;
  role: AccountRoleEnumKey;
}`,
      `export type AccountListOutput = Account[]`,
      `export type AccountSaveInput = Account`,
      `export type AccountSaveOutput = Account`,
    ]);
  });

  test('a null output', async () => {
    expectDeclarations(await typesOf(shapes.nullOutput), [`export type NothingOutput = null`]);
  });

  test('a nullable output is the type or null', async () => {
    expectDeclarations(await typesOf(shapes.nullableOutput), [
      `export type MaybeOutput = {
  a: string;
} | null`,
    ]);
  });

  test('an endpoint without output answers unknown', async () => {
    expectDeclarations(await typesOf(shapes.noOutput), [
      `export type FireInput = {
  a: string;
}`,
      `export type FireOutput = unknown`,
    ]);
  });

  test('a HEAD endpoint answers void', async () => {
    expectDeclarations(await typesOf(shapes.head), [
      `export type ExistsPath = {
  id: string;
}`,
      `export type ExistsOutput = void`,
    ]);
  });

  test('discriminated unions, with the enums inside named after the output', async () => {
    expectDeclarations(await typesOf(shapes.discriminatedUnion), [
      `export type DuInput = {
  type: 'card';
  number: string;
} | {
  type: 'cash';
}`,
      `export const duOutputReasonEnum = {
  funds: 'funds',
  fraud: 'fraud',
} as const;`,
      `export type DuOutputReasonEnumKey = (typeof duOutputReasonEnum)[keyof typeof duOutputReasonEnum]`,
      `export type DuOutput = {
  result: 'ok';
  id: number;
} | {
  result: 'declined';
  reason: DuOutputReasonEnumKey;
} | {
  result: 'error';
}`,
    ]);
  });

  test('plain unions, a nullable string, and a union of literals', async () => {
    expectDeclarations(await typesOf(shapes.plainUnions), [
      `export type UnionsInput = {
  a: string | number;
  b: {
    x: string;
  } | {
    y: number;
  };
  c: string | null;
  d: 'a' | 'b' | 3;
}`,
      `export type UnionsOutput = string | number[]`,
    ]);
  });

  test('records, intersections, catchall, strict and loose objects, any and unknown', async () => {
    expectDeclarations(await typesOf(shapes.objects), [
      `export type ObjectsInput = {
  rec: {
    [key: string]: number;
  };
  recEnum: Partial<Record<'a' | 'b', boolean>>;
  both: {
    a: string;
    b: number;
  };
  extra: {
    a: string;
    [key: string]: unknown;
  };
  strict: {
    a: string;
  };
  loose: {
    a: string;
    [key: string]: unknown;
  };
  any: unknown;
  unknown: unknown;
  nested: {
    deep: {
      deeper: {
        v: string;
      }[];
    };
  };
}`,
      `export type ObjectsOutput = {
  rec: {
    [key: string]: {
      n: number;
    };
  };
  any: unknown;
  unknown: unknown;
}`,
    ]);
  });

  test('enums of a path, a query, a body and a response are named after each', async () => {
    expectDeclarations(await typesOf(shapes.enums), [
      `export const enumRootOutput = {
  red: 'red',
  green: 'green',
} as const;`,
      `export type EnumRootOutputKey = (typeof enumRootOutput)[keyof typeof enumRootOutput]`,
      `export const enumsInputStatusEnum = {
  on: 'on',
  off: 'off',
} as const;`,
      `export type EnumsInputStatusEnumKey = (typeof enumsInputStatusEnum)[keyof typeof enumsInputStatusEnum]`,
      `export const enumsInputNestedLevel = {
  low: 'low',
  high: 'high',
} as const;`,
      `export type EnumsInputNestedLevelKey = (typeof enumsInputNestedLevel)[keyof typeof enumsInputNestedLevel]`,
      `export const enumsInputListEnum = {
  p: 'p',
  q: 'q',
} as const;`,
      `export type EnumsInputListEnumKey = (typeof enumsInputListEnum)[keyof typeof enumsInputListEnum]`,
      `export type EnumsInput = {
  status: EnumsInputStatusEnumKey;
  nested: {
    level: EnumsInputNestedLevelKey | null;
  };
  list: EnumsInputListEnumKey[];
}`,
      `export const enumsOutputStatusEnum = {
  on: 'on',
  off: 'off',
} as const;`,
      `export type EnumsOutputStatusEnumKey = (typeof enumsOutputStatusEnum)[keyof typeof enumsOutputStatusEnum]`,
      `export type EnumsOutput = {
  status: EnumsOutputStatusEnumKey;
  num: 1 | 2;
}`,
      `export type EnumRootOutput = EnumRootOutputKey`,
      `export const enumsKindEnum = {
  x: 'x',
  y: 'y',
} as const;`,
      `export type EnumsKindEnumKey = (typeof enumsKindEnum)[keyof typeof enumsKindEnum]`,
      `export type EnumsPath = {
  kind: EnumsKindEnumKey;
}`,
      `export const enumsSortEnum = {
  asc: 'asc',
  desc: 'desc',
} as const;`,
      `export type EnumsSortEnumKey = (typeof enumsSortEnum)[keyof typeof enumsSortEnum]`,
      `export const enumsFlagsEnum = {
  a: 'a',
  b: 'b',
} as const;`,
      `export type EnumsFlagsEnumKey = (typeof enumsFlagsEnum)[keyof typeof enumsFlagsEnum]`,
      `export type EnumsQuery = {
  sort?: EnumsSortEnumKey;
  flags?: EnumsFlagsEnumKey[];
}`,
    ]);
  });

  test('literals, and null', async () => {
    expectDeclarations(await typesOf(shapes.literals), [
      `export type LiteralsInput = {
  s: 'x';
  n: 3;
  b: true;
  nul: null;
}`,
      `export type LiteralsOutput = {
  s: 'x';
  n: 3;
  b: false;
}`,
    ]);
  });

  test('an input date is a string, nullable where it is', async () => {
    expectDeclarations(await typesOf(shapes.dates), [
      `export type DatesInput = {
  at: string;
  coerced: string;
  maybe: string | null;
  opt?: string;
  list: string[];
}`,
      `export type DatesOutput = {
  /**
   * @description
   * Format: \`date-time\`
   */
  at: string;
  maybe: string | null;
  list: string[];
}`,
      `export type DatesQuery = {
  since?: string;
}`,
    ]);
  });

  test('a bigint given a type', async () => {
    expectDeclarations(await typesOf(shapes.bigint), [
      `export type BigintInput = {
  big: string;
}`,
      `export type BigintOutput = {
  big: string;
}`,
    ]);
  });

  test('optional, nullable, nullish and defaulted properties', async () => {
    expectDeclarations(await typesOf(shapes.optionality), [
      `export type OptionalityInput = {
  req: string;
  opt?: string;
  nul: string | null;
  nullish?: string | null;
  /**
   * @default 'x'
   */
  def?: string;
  /**
   * @default 1
   */
  defNum?: number;
  /**
   * @default []
   */
  defArr?: string[];
  /**
   * @default {"a":1}
   */
  defObj?: {
    a: number;
  };
}`,
      `export type OptionalityOutput = {
  req: string;
  opt?: string;
  nul: string | null;
  nullish?: string | null;
  /**
   * @default 'x'
   */
  def: string;
}`,
    ]);
  });

  test('search parameters, a query with an id included', async () => {
    expectDeclarations(await typesOf(shapes.query), [
      `export type FiltersOutput = string`,
      `export type SearchOutput = {
  id: number;
}[]`,
      `export type FiltersQuery = {
  q: string;
}`,
      `export type SearchQuery = {
  q: string;
  /**
   * @minimum -9007199254740991
   * @maximum 9007199254740991
   * @default 1
   */
  page?: number;
  tags?: string[];
  filter?: {
    a: string;
    b: number;
  };
  flag?: boolean;
}`,
    ]);
  });

  test('typed path parameters, and one the endpoint does not declare is a string', async () => {
    expectDeclarations(await typesOf(shapes.pathParams), [
      `export type OrgsUsersOutput = {
  ok: boolean;
}`,
      `export type UntypedGoInput = {
  a: string;
}`,
      `export type OrgsUsersPath = {
  /**
   * @description
   * Format: \`uuid\`
   */
  orgId: string;
  userId: number;
}`,
      `export type UntypedGoPath = {
  slug: string;
}`,
      `export type UntypedGoOutput = unknown`,
    ]);
  });

  test('a shared schema whose output differs has its Output twin', async () => {
    expectDeclarations(await typesOf(shapes.sharedTwin), [
      `export type AddressOutput = {
  city: string;
  /**
   * @default 'GT'
   */
  country: string;
}`,
      `export type AddrGetOutput = {
  address: AddressOutput;
  others: AddressOutput[];
}`,
      `export type Address = {
  city: string;
  /**
   * @default 'GT'
   */
  country?: string;
}`,
      `export type AddrSaveInput = {
  address: Address;
}`,
      `export type AddrSaveOutput = unknown`,
    ]);
  });

  test('a shared schema used both ways alike is one type', async () => {
    expectDeclarations(await typesOf(shapes.sharedNoTwin), [
      `export type Money = {
  amount: number;
  currency: string;
}`,
      `export type MoneyPayInput = {
  price: Money;
}`,
      `export type MoneyPayOutput = {
  charged: Money;
}`,
      `export type MoneyTotalOutput = Money`,
    ]);
  });

  test('shared schemas whose ids have a "/" or a "~", and the twin of one', async () => {
    expectDeclarations(await typesOf(shapes.escapedIds), [
      `export type BillingInvoice = {
  number: string;
  /**
   * @default 'open'
   */
  status?: string;
}`,
      `export type BillingInvoiceOutput = {
  number: string;
  /**
   * @default 'open'
   */
  status: string;
}`,
      `export type NotesDraft = {
  text: string;
}`,
      `export type InvoiceSaveInput = {
  invoice: BillingInvoice;
  draft: NotesDraft;
}`,
      `export type InvoiceSaveOutput = {
  invoice: BillingInvoiceOutput;
  drafts: NotesDraft[];
}`,
      `export type DraftGetOutput = NotesDraft`,
    ]);
  });

  test('descriptions, every example, deprecation and titles', async () => {
    expectDeclarations(await typesOf(shapes.annotations), [
      `/**
 * @description The whole input
 */
export type AnnotatedInput = {
  /**
   * @description The name
   * @example Ada
   * @example Bob
   */
  name: string;
  /**
   * @deprecated
   */
  old?: string;
  /**
   * @description With a title
   */
  titled: number;
}`,
      `/**
 * @description The whole output
 */
export type AnnotatedOutput = {
  /**
   * @description Whether it worked
   */
  ok: boolean;
}`,
    ]);
  });

  test("a transform's input", async () => {
    expectDeclarations(await typesOf(shapes.transforms), [
      `export type TransformsInput = {
  trimmed: string;
  upper: string;
  piped: string;
  pre: number;
}`,
      `export type TransformsOutput = {
  n: number;
}`,
    ]);
  });

  test('formats and bounds', async () => {
    expectDeclarations(await typesOf(shapes.formats), [
      `export type FormatsInput = {
  /**
   * @description
   * Format: \`email\`
   */
  email: string;
  /**
   * @description
   * Format: \`uuid\`
   */
  uuid: string;
  /**
   * @description
   * Format: \`uri\`
   */
  url: string;
  /**
   * @minimum -9007199254740991
   * @maximum 9007199254740991
   */
  int: number;
  /**
   * @pattern ^id_-?\\d+(?:\\.\\d+)?$
   */
  tpl: string;
  /**
   * @minimum 1
   * @maximum 10
   */
  bounded: number;
  multiple: number;
  gt: number;
  /**
   * @minLength 2
   * @maxLength 8
   */
  len: string;
  /**
   * @pattern ^a+$
   */
  re: string;
  arr: string[];
  nonempty: number[];
  /**
   * @minimum -2147483648
   * @maximum 2147483647
   */
  int32: number;
  /**
   * @description
   * Format: \`base64\`
   * @pattern ^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$
   */
  b64: string;
  /**
   * @description
   * Format: \`date-time\`
   */
  iso: string;
  /**
   * @description
   * Format: \`date\`
   */
  isoDate: string;
}`,
      `export type FormatsOutput = {
  /**
   * @description
   * Format: \`email\`
   */
  email: string;
  /**
   * @minimum -9007199254740991
   * @maximum 9007199254740991
   */
  int: number;
  /**
   * @description
   * Format: \`date-time\`
   */
  iso: string;
}`,
    ]);
  });

  test('outputs that are not objects', async () => {
    expectDeclarations(await typesOf(shapes.rootOutputs), [
      `export type RootArrayOutput = {
  id: number;
}[]`,
      `export type RootBooleanOutput = boolean`,
      `/**
 * @description
 * Format: \`date-time\`
 */
export type RootDateOutput = string`,
      `export type RootNumberOutput = number`,
      `export type RootRecordOutput = {
  [key: string]: number;
}`,
      `export type RootStringOutput = string`,
    ]);
  });

  test('every method, with and without a body', async () => {
    expectDeclarations(await typesOf(shapes.methods), [
      `export type MGetOutput = string`,
      `export type MPatchInput = {
  a: string;
}`,
      `export type MPutInput = {
  a: string;
}`,
      `export type MPutOutput = string`,
      `export type MDeleteOutput = unknown`,
      `export type MGetQuery = {
  a: string;
}`,
      `export type MOptionsOutput = unknown`,
      `export type MPatchOutput = unknown`,
    ]);
  });

  test('a file', async () => {
    expectDeclarations(await typesOf(shapes.file), [
      `export type UploadInput = {
  /**
   * @description
   * Format: \`binary\`
   * @remarks Pass a \`File\` to send its filename. A plain \`Blob\` is sent with the filename \`blob\`.
   */
  file: Blob;
}`,
      `export type UploadOutput = unknown`,
    ]);
  });

  test('a success response with no body is void', async () => {
    expectDeclarations(await typesOf(shapes.successStatuses), [
      `export type MadeResponses = {
  '201': MadeOutput;
}`,
      `export type GoneOutput = void`,
      `export type GoneResponses = {
  '204': GoneOutput;
}`,
    ]);
  });
});
