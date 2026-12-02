---
description: The Node.js versions nestjs-endpoints supports, and the Node.js fix each lower bound is for, with the pull request that made it.
---

# Node.js versions

nestjs-endpoints supports **Node.js 24.22 or later in 24, and 26.9 or later**. Its `package.json`
says so in [`engines`](https://docs.npmjs.com/cli/configuring-npm/package-json#engines):

```json
"engines": { "node": "^24.22.0 || >=26.9.0" }
```

On another version, importing nestjs-endpoints throws an error that names the versions it
supports, so the app stops as it starts.

| Release line | Supported            | Why not                                                                    |
| ------------ | -------------------- | -------------------------------------------------------------------------- |
| 22           | No                   | No 22 release has the [watcher fix](#a-watching-app-can-exit-on-linux).    |
| 24           | From 24.22.0         | 24.0 to 24.21 don't have the [watcher fix](#a-watching-app-can-exit-on-linux). |
| 25           | No                   | It reached its [end of life](https://nodejs.org/en/about/previous-releases) without the watcher fix. |
| 26           | From 26.9.0          | 26.0 to 26.8 don't have the [watcher fix](#a-watching-app-can-exit-on-linux). |
| 27 and later | Yes                  |                                                                            |

## Why these versions

### A watching app can exit, on Linux

With [`watch`](./router.md) on, the app watches its endpoint folders for new files. On Linux, in
the versions this page leaves out, that watching keeps the process running: a script that starts
the app to do one thing, such as writing its clients, never ends by itself.

- **Fixed by** [nodejs/node#65486](https://github.com/nodejs/node/pull/65486). The pull request
  links no issue: it reports the bug and fixes it.
- **Released in** [Node.js 24.22.0](https://nodejs.org/en/blog/release/v24.22.0) and
  [Node.js 26.9.0](https://nodejs.org/en/blog/release/v26.9.0). It is on Node's main branch, which
  every later release line starts from.
