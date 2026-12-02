import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rendererFloatingVue, transformerTwoslash } from '@shikijs/vitepress-twoslash';
import ts from 'typescript';
import { defineConfig } from 'vitepress';
import llmstxt from 'vitepress-plugin-llms';
import { countTests } from './test-count';

const repo = 'https://github.com/rhyek/nestjs-endpoints';
// The repository's tests, as the home page's Solid feature gives the number.
const testCount = countTests().toLocaleString('en-US');
const site = 'https://nestjs-endpoints.dev';

/**
 * A file in docs/public/ by its URL, with a hash of its content as the query (`/logo-small.svg?v=…`).
 * VitePress serves public files under their own names, so without it a changed icon would keep
 * its URL, and browsers and the CDN would keep the old file.
 */
function versioned(url: string): string {
  // The dev server can hand the same frontmatter in again: hash the path, not a hashed URL.
  const file = url.split('?')[0]!;
  const hash = createHash('sha256')
    .update(readFileSync(new URL(`../public${file}`, import.meta.url)))
    .digest('hex')
    .slice(0, 8);
  return `${file}?v=${hash}`;
}

// The app the site's code samples are type-checked against (docs/snippets/): its endpoints, and
// the clients generated from them by `pnpm snippets`. A sample marked `twoslash` is compiled as a
// file in that folder, so it imports `./src/…` and `./generated/…` as that app's own code would.
//
// A sample that needs to sit in a folder of that app, for its relative imports, names itself
// `// @filename: src/…/<name>.sample.ts`. The name must not be a file that exists: a sample's
// file replaces a real one of the same path, for every sample compiled after it too.
//
// No trailing slash: with one, Twoslash reports no compiler errors.
const snippets = fileURLToPath(new URL('../snippets', import.meta.url));

// The samples compile with that app's own compiler options (docs/snippets/tsconfig.json).
const { options: compilerOptions } = ts.parseJsonConfigFileContent(
  ts.readConfigFile(path.join(snippets, 'tsconfig.json'), (file) => ts.sys.readFile(file)).config,
  ts.sys,
  snippets,
);

// The dev server answers only localhost unless DOCS_PUBLIC_ORIGIN names the origin of a TLS
// terminator in front of it (`DOCS_PUBLIC_ORIGIN=https://docs.example.test pnpm docs:dev`): it
// then accepts that host too. Live reload needs no setting: the page connects to the port it
// was loaded from, which is the terminator's through it and the dev server's on localhost.
const publicOrigin = process.env.DOCS_PUBLIC_ORIGIN
  ? new URL(process.env.DOCS_PUBLIC_ORIGIN)
  : undefined;

// A completion list (`^|`) floats under the end of its sample's last line, and takes no room of
// its own: the sample's block would end above it, and the list would cover the text below. This
// gives the block the list's height as padding. Measured in the browser, a list is 1.7em per item
// plus 0.8em around them, in the code's font size (0.875 of the block's). The 28px is the 8px
// between the line and the list, and the block's usual 20px of padding under the list.
const codeFontRatio = 0.875;
type CompletionNode = { type: string; completions: unknown[] };
const completionRoom = {
  name: 'completion-room',
  pre(node: { properties: { style?: string } }) {
    const meta = (this as unknown as { meta: { twoslash?: { nodes: CompletionNode[] } } }).meta;
    const lists = (meta.twoslash?.nodes ?? []).filter((n) => n.type === 'completion');
    if (lists.length === 0) {
      return;
    }
    const items = Math.max(...lists.map((n) => n.completions.length));
    const em = (0.8 + 1.7 * items) * codeFontRatio;
    node.properties.style = `${node.properties.style ?? ''};padding-bottom:calc(28px + ${em.toFixed(2)}em)`;
  },
};

// A `^?` shows its type in a box on a line of its own under the code, so what follows moves down
// with it. A floating popup covers the lines below it, and no number of blank lines fits every
// width.
//
// The queried name itself stays plain code, in a bare span. The renderer would make it an
// always-open popup with nothing in it, which shows as a second arrow beside the box's own. The
// span keeps the box's arrow under the middle of the name: the renderer reads the name's length
// from an element's text.
//
// The box starts under the name, so a long type on a name far to the right would run past the
// block's right edge and scroll. It moves left until it fits in the 66 columns a block shows
// (the width scripts/check-code-width.ts holds the code to), and its arrow moves right by as
// much, to stay under the name.
type HastNode = { type: string; [key: string]: unknown };
type LineQuery = NonNullable<ReturnType<typeof rendererFloatingVue>['lineQuery']>;
type ShownNode = ReturnType<LineQuery>[number];
const shownColumns = 66;
const lineQueries = rendererFloatingVue({ queryRendering: 'line' });
const lineQuery: LineQuery = lineQueries.lineQuery!;

/** The text of a tree of nodes, as its lines show it. */
function textOf(nodes: ShownNode[]): string {
  return nodes
    .map((n) => (n.type === 'text' ? n.value : n.type === 'element' ? textOf(n.children) : ''))
    .join('');
}

const twoslashRenderer = {
  ...lineQueries,
  nodeQuery: (_query: unknown, node: HastNode) => ({
    type: 'element' as const,
    tagName: 'span',
    properties: {},
    children: [node],
  }),
  lineQuery(this: ThisParameterType<LineQuery>, ...args: Parameters<LineQuery>) {
    const lines = lineQuery.apply(this, args);
    const [line] = lines;
    const [indent, box] = line?.type === 'element' ? line.children : [];
    if (indent?.type !== 'text' || box?.type !== 'element') {
      return lines;
    }
    const [arrow, ...content] = box.children;
    // The type's longest line, and the box's padding, about a column on each side.
    const width =
      Math.max(
        ...textOf(content)
          .split('\n')
          .map((l) => l.length),
      ) + 2;
    const column = indent.value.length;
    const shift = Math.min(column, Math.max(0, column + width - shownColumns));
    if (shift > 0 && arrow?.type === 'element') {
      indent.value = ' '.repeat(column - shift);
      arrow.properties.style = `left: calc(1em + ${shift}ch)`;
    }
    return lines;
  },
};

export default defineConfig({
  title: 'nestjs-endpoints',
  description: 'Small files, serious APIs. End-to-end type safety, built on NestJS controllers.',
  cleanUrls: true,
  lastUpdated: false,
  sitemap: { hostname: site },
  // The samples' app is TypeScript the samples import, not pages.
  srcExclude: ['snippets/**'],

  head: [
    // The icon (logo/, linked into docs/public/): its small-size file in the browser tab, as an
    // SVG and as a PNG for browsers that take no SVG there; a square one for an iPhone's home
    // screen; and a square one for a link's preview.
    ['link', { rel: 'icon', href: versioned('/logo-small.svg'), type: 'image/svg+xml' }],
    [
      'link',
      { rel: 'icon', href: versioned('/favicon-32.png'), type: 'image/png', sizes: '32x32' },
    ],
    ['link', { rel: 'apple-touch-icon', href: versioned('/apple-touch-icon.png') }],
    ['meta', { property: 'og:image', content: `${site}${versioned('/og-image.png')}` }],
    ['meta', { property: 'og:image:width', content: '512' }],
    ['meta', { property: 'og:image:height', content: '512' }],
    ['meta', { property: 'og:image:alt', content: 'nestjs-endpoints' }],
    // X draws a link as a small square image beside its title and description.
    ['meta', { name: 'twitter:card', content: 'summary' }],
    // Cookieless page-view counts (Umami), served from the site's own subdomain. `defer` keeps it
    // off the render path, and a failed report is dropped silently, so the site never waits on
    // it. `data-host-url` is required: without it the tracker posts relative to the script's
    // directory. `data-domains` keeps local dev servers from being counted.
    [
      'script',
      {
        defer: '',
        src: 'https://u.nestjs-endpoints.dev/w/s.js',
        'data-host-url': 'https://u.nestjs-endpoints.dev',
        'data-website-id': 'dac4d8d0-d9cc-4af6-9ff0-09d9df84f5da',
        'data-domains': 'nestjs-endpoints.dev',
      },
    ],
  ],

  // `{{ testCount }}` in the home page's features is the repository's number of tests, as
  // scripts/test.sh last recorded it, so the page is rendered with it.
  transformPageData(pageData) {
    for (const feature of (pageData.frontmatter.features ?? []) as { details?: string }[]) {
      feature.details = feature.details?.replaceAll('{{ testCount }}', testCount);
    }
  },

  // Each page's link preview names the page: its title, its description and its URL.
  transformHead({ pageData, title, description }) {
    const path = pageData.relativePath.replace(/\.md$/, '').replace(/(^|\/)index$/, '$1');
    return [
      ['meta', { property: 'og:type', content: 'website' }],
      ['meta', { property: 'og:site_name', content: 'nestjs-endpoints' }],
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: description }],
      ['meta', { property: 'og:url', content: `${site}/${path}` }],
    ];
  },

  themeConfig: {
    logo: { src: versioned('/logo-small.svg'), alt: '' },
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '^/guide/' },
      { text: 'Clients', link: '/clients/codegen', activeMatch: '^/clients/' },
      { text: 'Reference', link: '/reference/endpoint', activeMatch: '^/reference/' },
      { text: 'Recipes', link: '/recipes/tanstack-form', activeMatch: '^/recipes/' },
      { text: 'AI agents', link: '/ai/overview', activeMatch: '^/ai/' },
      { text: 'Changelog', link: `${repo}/blob/main/CHANGELOG.md` },
    ],
    sidebar: [
      {
        text: 'Introduction',
        items: [
          { text: 'Getting started', link: '/guide/getting-started' },
          { text: 'Why nestjs-endpoints', link: '/guide/why' },
          { text: 'How it fits NestJS', link: '/guide/nestjs' },
          { text: 'Performance', link: '/guide/performance' },
        ],
      },
      {
        text: 'Endpoints',
        items: [
          { text: 'Writing an endpoint', link: '/guide/endpoints' },
          { text: 'Typed result unions', link: '/guide/result-unions' },
          { text: 'A full endpoint', link: '/guide/full-endpoint' },
        ],
      },
      {
        text: 'Routing',
        items: [
          { text: 'File-based routing', link: '/guide/file-based-routing' },
          { text: 'Routers', link: '/guide/routers' },
          { text: 'Router scope', link: '/guide/router-scope' },
        ],
      },
      // What endpoints and routers both declare.
      {
        text: 'Building blocks',
        items: [
          { text: 'Dependency injection', link: '/guide/dependency-injection' },
          { text: 'Async interceptors', link: '/guide/async-interceptors' },
          { text: 'State and lifecycle', link: '/guide/state-and-lifecycle' },
        ],
      },
      {
        text: 'Clients',
        items: [
          { text: 'Generating clients', link: '/clients/codegen' },
          { text: 'Architecture', link: '/clients/architecture' },
          { text: 'Calling the API', link: '/clients/calls' },
          { text: 'fetch', link: '/clients/fetch' },
          { text: 'axios', link: '/clients/axios' },
          { text: 'React Query', link: '/clients/react-query' },
          { text: 'Namespaces', link: '/clients/namespaces' },
          { text: 'Descriptions', link: '/clients/descriptions' },
          { text: 'OpenAPI', link: '/clients/openapi' },
        ],
      },
      // What the pages above build to: how to lay an API out with them, run it and test it.
      {
        text: 'In practice',
        items: [
          { text: 'Recommended architecture', link: '/guide/architecture' },
          { text: 'Development', link: '/guide/development' },
          { text: 'Testing', link: '/guide/testing' },
        ],
      },
      {
        text: 'AI agents',
        items: [{ text: 'Built for agents', link: '/ai/overview' }],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Endpoint options', link: '/reference/endpoint' },
          { text: 'Router options', link: '/reference/router' },
          { text: 'Exports', link: '/reference/exports' },
          { text: 'Node.js versions', link: '/reference/node-versions' },
          { text: 'Troubleshooting', link: '/reference/troubleshooting' },
        ],
      },
      {
        text: 'Recipes',
        items: [{ text: 'Forms with TanStack Form', link: '/recipes/tanstack-form' }],
      },
    ],
    socialLinks: [
      { icon: 'github', link: repo },
      { icon: 'npm', link: 'https://www.npmjs.com/package/nestjs-endpoints' },
    ],
    search: { provider: 'local' },
    outline: [2, 3],
    editLink: { pattern: `${repo}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    footer: { message: 'Released under the MIT License.' },
  },

  // llms.txt, llms-full.txt and a Markdown copy of every page, generated from the same files.
  // scripts/package-docs.ts copies them into the npm package, into the docs of the skill
  // `nestjs-endpoints skills sync` links. The index opens by sending a coding agent to the
  // playbook, so whatever points an agent at llms.txt names this one file.
  vite: {
    server: publicOrigin && { allowedHosts: [publicOrigin.hostname] },
    plugins: [
      llmstxt({
        ignoreFiles: [
          '.vitepress/**',
          'snippets/**',
          'node_modules/**',
          // A page that only sends its old URL on.
          'guide/what-flows-down.md',
          'guide/router-context.md',
          'guide/responses.md',
        ],
        customLLMsTxtTemplate: [
          '# {title}',
          '{description}',
          '{details}',
          '{agents}',
          '## Table of Contents',
          '{toc}',
        ].join('\n\n'),
        customTemplateVariables: {
          agents:
            '**Coding agents:** read the [Agent playbook](/ai/playbook.md) first, then [Recommended architecture](/guide/architecture.md). The playbook has the rules and a recipe for each task, and links to the pages below.',
        },
      }),
    ],
  },

  markdown: {
    // `<Endpoint>` and `<Owner>` are words in a sentence (theme/Endpoint.vue,
    // theme/flows/Owner.vue). A component's tag is otherwise a block wherever it starts a
    // line, which would end the paragraph the word is in.
    component: { inlineTags: ['Endpoint', 'Owner'] },
    codeTransformers: [
      transformerTwoslash({
        twoslashOptions: { vfsRoot: snippets, compilerOptions },
        renderer: twoslashRenderer,
      }),
      completionRoom,
    ],
    // Twoslash's popups are highlighted as these, whatever the page's own samples use.
    languages: ['ts', 'tsx', 'js', 'json', 'bash'],
  },
});
