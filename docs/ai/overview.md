---
description: How nestjs-endpoints gets a coding agent to build a clean API - a skill that loads when it works on your endpoints, the installed version's docs and agent playbook, and the skills sync command that sets it up.
---

# Built for agents

A coding agent writes a good API with nestjs-endpoints when it has read how the library wants one
written, for the version you installed. The package ships a skill that has Claude Code and Codex
read its docs before they touch an endpoint: <llm-exclude>the <a href="/ai/playbook.md" target="_blank">agent playbook</a></llm-exclude><llm-only>the [agent playbook](./playbook.md)</llm-only>, with the rules
and a recipe for each task, and the [recommended architecture](../guide/architecture.md).

## Set it up

Run `skills sync` once in a repository, where you installed the package:

::: code-group

```bash [npm]
npx nestjs-endpoints skills sync
```

```bash [pnpm]
pnpm exec nestjs-endpoints skills sync
```

:::

It asks which agents to set up, with the ones your repository already has a folder for selected,
and links the skill into each:

| Folder           | Read by                                             |
| ---------------- | --------------------------------------------------- |
| `.claude/skills` | Claude Code.                                        |
| `.agents/skills` | Codex, and other agents that read `.agents/skills`. |

```
.claude/skills/
└── nestjs-endpoints  → node_modules/nestjs-endpoints/…
```

- **It is a link into the installed package.** Upgrading nestjs-endpoints upgrades the skill and
  the docs with it, and there is nothing to run again.
- **Commit it.** Everyone who clones the repository and installs its dependencies has the skill.
- **In a monorepo, one run covers every API.** Where two APIs install different versions, an
  agent reads the docs of the one it is working on.

## `llms.txt` on the site

For a tool that works outside your repository, the same docs follow the
[llms.txt](https://llmstxt.org/) convention on this site:

| URL                                          | What it is                                       |
| -------------------------------------------- | ------------------------------------------------ |
| `https://nestjs-endpoints.dev/llms.txt`      | An index: one line per page, with a description. |
| `https://nestjs-endpoints.dev/llms-full.txt` | Every page in one file.                          |
| `https://nestjs-endpoints.dev/<page>.md`     | Any page as Markdown: add `.md` to its URL.      |

They describe the latest release.
