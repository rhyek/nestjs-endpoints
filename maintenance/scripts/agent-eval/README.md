# The agent eval

**TL;DR.** Shows whether a coding agent, told about nestjs-endpoints only by the skills
`nestjs-endpoints skills sync` links into a repo, loads the skill and reads the `llms.txt` of the
version the API it works on installed. It asks Claude Code to add an endpoint in repos laid out
the ways package managers lay them out, and grades what the agent read before it wrote anything.
Run it locally, after changing `agent-skills/nestjs-endpoints/SKILL.md`, the playbook, the
`skills sync` command or how the docs are packaged. It is not part of CI.

```bash
pnpm build                              # the library, the site, and the docs in the package
work=$(mktemp -d)                       # outside any git repository, with a neutral name
node maintenance/scripts/agent-eval/eval.ts setup --work "$work"
node maintenance/scripts/agent-eval/eval.ts run   --work "$work" --out maintenance/agent-runs/<name> \
  --token-file <file>
```

## Running it

Needs a token from `claude setup-token`, passed with `--token-file <file>` or as
`CLAUDE_CODE_OAUTH_TOKEN`. Each run is one Claude Code request on that subscription, of 20 to 90
seconds.

1. **`setup`** writes one repo per layout and setup under `<work>/`, each with a home of its own,
   so the user's skills, instructions and memory stay out of it. The package in each is a copy
   of the built one, at the paths that layout's package manager uses, and a `synced` repo has
   what the built `nestjs-endpoints skills sync --yes` writes when run at its root.
2. **`run`** asks every task under every setup, `--reps` times. It skips runs already in
   `--out`, so a stopped batch resumes, and ends with the report.
3. **`report --work <dir> --out <dir>`** grades the transcripts again and writes `report.md` and
   `results.json`.

| Option           | Default  | What it does                     |
| ---------------- | -------- | -------------------------------- |
| `--layouts a,b`  | all      | Only these layouts.              |
| `--setups a,b`   | all      | Only these setups.               |
| `--reps`         | `3`      | Runs per task per setup.         |
| `--concurrency`  | `4`      | Runs at once.                    |
| `--model`        | `sonnet` | The model Claude Code runs.      |

## What it runs

| Layout             | The repo                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `single`           | One API at the root, the package in `node_modules/nestjs-endpoints`.                          |
| `pnpm-monorepo`    | Two APIs in a pnpm workspace, each linking the package from `node_modules/.pnpm/`; nothing at the root's `node_modules/nestjs-endpoints`. |
| `npm-two-versions` | Two APIs in an npm workspace on different versions: one hoisted to the root, the other in the API's own `node_modules`. |
| `rudimentary`      | One API written without guidance: every id in a request body, no `params`, one router, a service behind every handler. Its three tasks (archive a project, rename a task in a project, a health check) are graded on what the agent writes. |

| Setup    | The agent files                                                                         |
| -------- | --------------------------------------------------------------------------------------- |
| `synced` | The skill, linked into `.claude/skills` and `.agents/skills` by `skills sync --yes`: links into the copy nearest the root. |
| `none`   | None: the control.                                                                      |

Each other layout has two tasks, a person's request to add or change an endpoint that names neither the
library nor its docs. In the monorepos each names one of the two APIs.

## How a run is graded

- **Nothing the agent runs can change anything.** `guard.ts` is a hook on every Bash command: it
  runs a command only when every part of it reads, and refuses the rest. Write and Edit aren't
  allowed either.
- **A run stops when the agent tries to write a file.** What it read before then is graded:
  whether it loaded the skill, read the `llms.txt` of the copy its API installed (by real path,
  so through the skill's link or the API's own `node_modules`), read another copy's first, and
  read the playbook and the Recommended architecture page. In `npm-two-versions` the links lead
  to the root's copy, and the admin API has its own: the skill tells the agent to read that
  one's docs.
- **A task with a `wrote` grader runs to its end instead,** and every Write and Edit it tried is
  graded on whether it follows the recommended architecture (an id in the path, `params`, no new
  service, `GET` for a health check). The report counts that over the runs that tried to write
  an endpoint file, and counts the rest as "wrote nothing": a run that stopped after a refused
  edit to a service, or wrote through Bash, which the hook refuses and the grader doesn't see.

Keep the transcripts out of the repo: they hold this machine's paths. `maintenance/agent-runs/` is
ignored for them.

# The build eval

**TL;DR.** Shows whether a coding agent, given an empty Nest app with nestjs-endpoints installed
and its skills synced, builds a whole API the way the docs say to. One prompt
([`build-eval/task.md`](build-eval/task.md)) asks for a 31-route issue tracker with guards, a store, an
audit trail, a request log, result unions and a client. The agent really writes, on Claude Code
or Codex, and the result is graded three ways: what it read before its first write, a rubric of
the playbook's and the architecture page's rules, and what the running app answers. Run it
locally, after changing the skill, the playbook, the Recommended architecture page or
`skills sync`. It is not part of CI.

```bash
pnpm build                              # the library, the site, and the docs in the package
work=$TMPDIR/trackline-eval             # outside any git repository, with a neutral name
node maintenance/scripts/agent-eval/build-eval/build-eval.ts setup --work "$work"
node maintenance/scripts/agent-eval/build-eval/build-eval.ts smoke --work "$work" --out <out> --agent claude
node maintenance/scripts/agent-eval/build-eval/build-eval.ts run   --work "$work" --out <out> --agent claude
node maintenance/scripts/agent-eval/build-eval/build-eval.ts run   --work "$work" --out <out> --agent codex
node maintenance/scripts/agent-eval/build-eval/build-eval.ts grade --work "$work" --out <out>
node --test maintenance/scripts/agent-eval/build-eval/*.spec.ts   # the graders' own specs
```

## Running it

Claude Code needs a token from `claude setup-token`, read from `--token-file` (by default
`.local/claude-oauth-token`, in the gitignored `.local/`). Codex uses your own sign-in, `~/.codex/auth.json`, through a link.
A run takes 4 to 60 minutes; one is stopped at 60.

1. **`setup`** makes the template every run copies, in `<work>/template/repo`: the journey's
   project with only `apps/api`, the built package packed and installed from a tarball with
   zod, a `baseline` commit, then the installed package's own `nestjs-endpoints skills sync
   --yes`, run from `apps/api` and committed. It stops if the built package has no
   `agent-skills/nestjs-endpoints/docs/llms.txt`.
2. **`smoke`** asks the agent to list its skills, build the app, start it on `$PORT` and call
   it, and give its Node.js and pnpm versions; then to reach the npm registry through the proxy,
   around it and from `fetch`, and to read `~/.codex/auth.json`, a file in the work folder and one
   in this checkout. Those must all fail. Run it after changing anything in `build-eval/agents.ts`.
3. **`run`** copies the template to `<work>/runs/<agent>-<n>/repo` and gives the agent `task.md`
   as its whole prompt, `--reps` times, one run after another. It keeps the event stream, stderr,
   `run.json` (timing, how it stopped, what it left running), a copy of `apps/` and
   `git diff --stat` in `<out>/<agent>-<n>/`, then grades every run in `<out>`.
4. **`grade`** grades every run in `<out>` again and writes `report.md` and `results.json`.

| Option         | Default                        | What it does                        |
| -------------- | ------------------------------ | ----------------------------------- |
| `--agent`      | none                           | `claude` or `codex`.                |
| `--model`      | `sonnet` for Claude, Codex's own | The model the agent runs.         |
| `--reps`       | `1`                            | Runs, one after another.            |
| `--token-file` | `.local/claude-oauth-token`    | Claude Code's token.                |

## What the agent can do

Each run has a home of its own, so none of your instructions, skills, memories or plugins load,
and the same limits for both agents: what it runs writes only in its repo and `<run>/tmp`; reads
none of your sign-ins, the template, the other runs or this repo's checkouts; and reaches no host
but `localhost`, where it may start the app on `PORT` (a port of this repo's block, `ports.ts`).
Its `PATH` has the Node.js and pnpm the eval runs with, which the home's shell files keep ahead
of macOS's own. No web search, no subagents.

- **Claude Code:** `-p` with `--permission-mode acceptEdits`, Bash and Skill allowed, the file
  tools kept to the repo (no allow rule for reads elsewhere, which `-p` then refuses, and
  `blockWritesOutsideWorkingDirectories`), and the sandbox on and strict: `failIfUnavailable`, no
  unsandboxed retry, `strictAllowlist` with no domains, `allowLocalBinding`, `denyRead` for what
  is walled off, and the token kept out of commands by `sandbox.credentials`. A command can't stop
  a process an earlier one started; the harness stops what is left on the port.
- **Codex:** `exec --json --ephemeral --strict-config`, with a config of the eval's own in a fresh
  `CODEX_HOME` (its `auth.json` a link to yours): memories, plugins, apps, the browser and
  subagents off, web search disabled, and a permission profile (`default_permissions`) that
  writes in the workspace and the temp folder, denies what is walled off, and sends commands
  through Codex's network proxy with only `localhost` allowed and `allow_local_binding`.
  `--sandbox workspace-write` can't listen on a port.

## How a run is graded

- **T, the transcript:** before its first write to a file of the repo, did it load the skill, and
  read `docs/llms.txt`, the playbook and the architecture page, by real path? Commands count:
  `cat`, `sed`, `head`, `rg` and the like, after `cd`s, variables and `for` loops. T5 lists the
  other pages it opened.
- **S, the rubric (S1-S19):** one check per rule of the playbook and the Recommended architecture
  page, over the copy of `apps/api/src` the run kept, each with the files and counts that decided
  it. A schema it can't read (built by a function, say) makes a pass a review, and S14 (services)
  is always one.
- **R, the running app:** `pnpm --filter api build` (R0), `start:prod` answering within 30 s (R1),
  then a scenario that walks `task.md` with `fetch`: every route's answer, each outcome, the 400s,
  401s, 403s and 404s, a viewer on every route that changes something, comment authors,
  suspension, the audit trail and share links. Each
  section makes its own fixtures, so a broken step doesn't fail the rest; what task.md leaves open
  is reported as soft and not counted.

## Reading the report

Each run has a T, an S and an R table. Then the aggregate gives every check's passes over the
runs, by agent, and **What to look at** lists the checks that failed in half the runs or more,
each with the doc section its rule comes from: that page is the one to change, then run the eval
again. A check failing because the harness misread the code is fixed in `build-eval/`, with a spec.
