# Client generation and the dev server: the races, the options, the choice

Maintainers' notes, not for the docs site. Written 2026-11-30, after the 3.3.0 pull request
surfaced a series of flaky failures in the `test-journey` suite on CI's Linux runners.

## How a client reaches a running dev server

A generated client is a set of files, not one:

```
apps/web/src/api-client.tsx          ← the wrapper: the one file users import
apps/web/src/api-client/
  types.ts  schemas.ts               ← per build
  clients/{queries,mutations}.ts     ← per build (request functions, one file per kind)
  hooks/{queries,mutations}.ts       ← per build (React Query hooks, one file per kind)
  query-client.ts mutation-client.ts ← our per-kind `Options` override (fixed)
  context.ts binding.ts …            ← our templates (fixed)
  .kubb/…                            ← Kubb's runtime (fixed; changes only on a Kubb upgrade)
```

The per-kind files exist because queries and mutations import `Options`/`RequestConfig` from two
different modules of ours: queries get `retry` without `methods`, mutations get no `retry`, both
get no `auth`/`security`. Kubb can't tell the kinds apart inside one shared `Options`
(`<Op>Options` is structural; two empty requests are the same type), so the kind is decided by
which file an operation is written to (plugin `importPath` + `override`, resolver `file.name` /
`file.path`).

In development an app regenerates its clients as it starts (`generateClientsOnStart`), and the
web app's Vite dev server watches the folder and hot-updates the page. Everything below is about
what Vite sees while a multi-file client changes under it.

## What went wrong (all on Linux, none on macOS)

Linux's watcher (inotify through chokidar, inside Vite) behaves differently from macOS's
FSEvents, and CI's runners are slow enough to widen every window. Each failure below is a moment
where the page or the test saw an in-between state.

1. **Wrapper before its modules.** Kubb writes a build's files in parallel; the wrapper could land
   before the `clients/queries.ts` it imports. Vite: "Failed to resolve import".
2. **Folders deleted and recreated.** When a build emptied `hooks/`/`clients/` (all endpoints
   deleted, or a rename's in-between), cleanup removed the folder and the next build recreated it.
   inotify loses the watch on a recreated folder, so Vite kept serving the old module forever
   (`Function.prototype.apply was called on undefined` through 30 s of reloads).
3. **Half-written files.** Kubb's disk storage truncates then writes. A reload that read a module
   mid-write let Vite cache an empty or partial module, which then stuck.
4. **Clients written before the app listens.** `onApplicationBootstrap` runs before `listen()`; the
   hot update made the page refetch into a closed port (`ERR_CONNECTION_REFUSED`). Separately, the
   journey took "Nest application successfully started" as "up", but NestJS logs it at the end of
   `init()`, before `listen()`.
5. **The harness read mid-write.** The journey's snapshot of the client could include a `.tmp` file
   and the old wrapper while already passing the step's check.
6. **Wrapper's update before the modules' invalidation.** After the client write became one step
   (build in memory, then write), the modules and the wrapper were renamed into place within
   milliseconds. Vite serves a module it already served from its transform cache until a change
   event invalidates it; chokidar (`atomic: true` on Linux) holds a renamed-over file's change for
   up to ~100 ms, and several files' events can arrive in any order. When the wrapper's change won,
   its hot update imported the still-cached `clients/queries.ts`: "does not provide an export named
   'health'".

How it was found: the journey printed nothing useful on failure, so diagnostics were added (the
page's errors, failed requests, HTML, the dev servers' output, and on-disk vs served exports). The
races never reproduced on macOS or on the 16-core home Linux box; pinned to two cores
(`taskset -c 0,1`) problems 2–5 reproduced within two or three runs. That loop, then 10 CI reruns,
was the verification for each fix. Problem 6 only showed on CI (not in 10 two-core runs).

## What we did

| Problem | Fix |
| --- | --- |
| 1, 6 | One write step (`codegen/kubb/client-files.ts`, `writeClient`): Kubb builds into `memoryStorage`, then new modules, then changed modules, then — after a settle interval when an existing module was replaced — the wrapper, then stale files are removed. |
| 2 | The layout's own folders (`clients/`, `hooks/`, `.kubb/`) are never removed, even when empty. |
| 3 | Every file is written whole: a temp file in the same folder, renamed over the target. Unchanged files aren't touched. |
| 4 | `generateClientsOnStart` writes once the HTTP server emits `'listening'` (an app that never listens writes none; `nestjs-endpoints generate` and `setupCodegen` are unaffected). The journey waits for the API to accept a connection. |
| 5 | The journey reads the client only once two reads 300 ms apart match and no `.tmp` file is present, then applies the step's check. |

A side benefit of the one write step: a build that fails writes nothing, so the client on disk
stays usable (it used to delete the wrapper to force a rebuild).

## Problem 6: the options and the choice

POSIX has no multi-file write transactions. `rename()` replaces one file atomically; Linux's
`renameat2(RENAME_EXCHANGE)` and macOS's `renamex_np(RENAME_SWAP)` swap two paths (directories
too) but Node doesn't expose them. And atomicity on disk isn't the problem: Vite turns each file's
watcher event into its own update, in the watcher's order, with no notion of "these changed
together".

| Option | Deterministic | Cost | Verdict |
| --- | --- | --- | --- |
| **Settle interval** before the wrapper (`WATCHER_SETTLE_MS = 200`, longer than chokidar's 100 ms atomic window), only when an existing module was replaced | No — timing, tied to a known watcher window | ~20 lines; ≤200 ms on a regeneration that replaces modules | **Chosen** |
| **Content-hashed module folder** (`api-client/<hash>/…`, wrapper switches last; Vite never serves a new path from cache) | Yes | Every change renames the whole per-build folder | Rejected: one file's change shouldn't add a whole-folder rename to PR reviews of a committed client |
| **One-file client** (everything inlined into the wrapper: one write, one event) | Yes, for per-build code | Kubb has no documented option. Plugins writing to one `output.path` do merge (by source behavior, `FileManager.#defer`), but the two kinds' `Options` imports then collide (duplicate identifiers), and Kubb can't alias or rename that template import. It would mean dropping per-kind `retry`/`auth` typing, or a custom generator on Kubb internals | Rejected: undoes the per-kind typing decision |

Why the settle interval is acceptable: it only applies when a module the dev server may have
cached was replaced (new modules are read from disk anyway), it costs nothing when nothing
changed, and the window it waits out is chokidar's atomic-write behavior. If a future
Vite/chokidar changes that window, `WATCHER_SETTLE_MS` is the one place to revisit.

## If it flakes again

- Read the journey's failure diagnostics first: page errors, failed requests, and the on-disk vs
  served exports of `hooks/queries.ts` tell a stale module from a missing one.
- Reproduce on Linux with two cores (`taskset -c 0,1`) before trying fixes; macOS won't show it.
- Keep the invariants: every file written whole; new before changed before the wrapper; stale
  removal after the wrapper; layout folders never removed; clients written after `listen()`; the
  harness waits on state (port accepting, client settled), never on log lines alone.
