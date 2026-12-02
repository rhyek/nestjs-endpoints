import { readFileSync } from 'node:fs';
import path from 'node:path';
import { API } from 'typescript/sync';

// What an editor shows on hover over a generated client's method, a React Query hook, and a field
// of a request, as TypeScript documents each in `hover-probe.ts`: the endpoint's route, summary and
// description, the field's description, and a mutation's signature, with the types it is named by.

const project = path.resolve(import.meta.dirname, '../tsconfig.json');
const probe = path.resolve(import.meta.dirname, 'hover-probe.ts');

/** The documentation and type TypeScript gives the name that ends where `text` does in the probe. */
function hoverOf(text: string) {
  const source = readFileSync(probe, 'utf8');
  const api = new API();
  try {
    const snapshot = api.createSnapshot({ openProjects: [project] });
    const { checker } = snapshot.getConfiguredProject(project)!;
    const symbol = checker.getSymbolAtPosition(probe, source.indexOf(text) + text.length - 1);
    if (!symbol) {
      throw new Error(`no symbol at ${text}`);
    }
    return {
      documentation: checker.getDocumentationCommentOfSymbol(symbol),
      tags: checker.getJsDocTagsOfSymbol(symbol).map(({ name, text }) => ({ name, text })),
      type: checker.typeToString(checker.getTypeOfSymbol(symbol)),
    };
  } finally {
    api.close();
  }
}

const operation = {
  documentation: '`POST /search`',
  tags: [
    { name: 'description', text: 'Finds what matches a term, a page at a time.' },
    { name: 'summary', text: 'Search' },
  ],
};

describe('a hover shows', () => {
  test.each([
    'fetchClient().search',
    'axiosClient().search',
    'reactQuery.search',
    'reactQuery.useSearch',
  ])("the endpoint's route, description and summary on %s", (text) => {
    expect(hoverOf(text)).toMatchObject(operation);
  });

  // A request function, its hook and its options read as Kubb writes them, typed by the runtime
  // module of their kind.
  test.each([
    ['fetchClient().receipt', '(options: Options<ReceiptOptions, ThrowOnError>)'],
    ['axiosClient().receipt', '(options: Options<ReceiptOptions, ThrowOnError>)'],
    ['reactQuery.receipt', '(options: Options<ReceiptOptions, ThrowOnError>)'],
    [
      'reactQuery.useReceipt',
      'UseMutationOptions<ReceiptOutput, ResponseErrorConfig<Error>, ReceiptOptions, TContext>',
    ],
    ['reactQuery.receipt.mutationOptions', '(config?: Partial<Omit<RequestConfig,'],
  ])("a mutation's options, as Kubb writes them, on %s", (text, signature) => {
    expect(hoverOf(text).type).toContain(signature);
  });

  test.each([
    ['fetchClient().search', '(options: Options<SearchOptions, ThrowOnError>)'],
    ['axiosClient().search', '(options: Options<SearchOptions, ThrowOnError>)'],
    ['reactQuery.search', '(options: Options<SearchOptions, ThrowOnError>)'],
    ['reactQuery.useSearch', '({ body, query }: { body: SearchInput'],
    [
      'reactQuery.search.queryOptions',
      '({ query, body }: SearchOptions, config?: Partial<Omit<RequestConfig,',
    ],
  ])("a query's options, as Kubb writes them, on %s", (text, signature) => {
    expect(hoverOf(text).type).toContain(signature);
  });

  test("a request field's description", () => {
    expect(hoverOf('body.term')).toMatchObject({
      tags: expect.arrayContaining([{ name: 'description', text: 'What to look for' }]),
    });
  });
});
