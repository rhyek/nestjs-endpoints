# Public docs — link every API of another library to its own documentation

**When a page names a method, function, decorator, class, option or command of another
library, link its first mention on that page to that library's documentation.** A reader who
meets `.meta()`, `@UseGuards()`, `queryOptions` or `server.deps.inline` in our docs should be one
click from what it does, without guessing whether it is ours.

This covers everything under `docs/` (the documentation site), `README.md` and the examples'
READMEs. Another library is anything nestjs-endpoints doesn't export itself: Zod, NestJS and its
packages (`@nestjs/common`, `@nestjs/core`, `@nestjs/testing`, `@nestjs/swagger`, the platform
adapters), TanStack Query, axios, Kubb, Vitest, supertest, Drizzle, Node.js, TypeScript, pnpm, and
the like. `z` is Zod's, re-exported: what is called on it is Zod's.

- **The first mention on each page, in prose or a table**, as `` [`.meta()`](https://zod.dev/metadata#meta) ``.
  Later mentions on the same page stay plain. Each page is read on its own, so each links its own
  first mention.
- **Not in code blocks, headings or diagrams** (the flow components, such as `<FlowLane>`), which
  can't hold a link or are styled for plain code. When a sample or a diagram is the first place a
  page uses an API, link the first mention in the text around it.
- **The most specific page and anchor the library has**: the entry for that method, not the
  library's home page. Open the page and check the anchor exists before you link it; a link that
  lands at the top of a long page is a guess.
- **The library's own current docs**, never a blog post, a tutorial or a mirror. When the only
  place a library explains an API is its release notes (as Zod's `.overwrite()`, documented only at
  `https://zod.dev/v4#overwrite`), link those.
- **What the library has no page for stays unlinked** rather than linked to something close.
- **Our own APIs link to our own pages**, by relative path, as the docs already do.
