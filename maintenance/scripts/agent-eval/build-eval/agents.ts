// How the build eval starts each agent: its command line, and an environment of its own, so that
// none of the developer's instructions, skills, memories or plugins reach it, and so that what it
// runs can write only inside its run's folder and reach no network beyond the ports it listens on.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type AgentName = 'claude' | 'codex';
export const AGENTS: readonly AgentName[] = ['claude', 'codex'];

/** The folders of one run: the repo the agent works in, and what is its own beside it. */
export interface RunDirs {
  /** `<work>/runs/<agent>-<n>`. */
  dir: string;
  repo: string;
  /** The agent's `HOME`. */
  home: string;
  /** `TMPDIR`, and the package managers' caches and state under it. */
  tmp: string;
}

/**
 * The shell files of a run's home. A login shell runs macOS's `path_helper` (`/etc/zprofile`),
 * which puts the system's Node.js and pnpm ahead of the ones `PATH` gives; the home's own
 * `.zprofile`, read after it, puts them back.
 */
export function writeShellFiles(dirs: RunDirs): void {
  const line = `export PATH=${JSON.stringify(agentPath())}\n`;
  for (const file of ['.zprofile', '.bash_profile', '.bashrc']) {
    fs.writeFileSync(path.join(dirs.home, file), line);
  }
  // A background job's lower priority is a call the sandbox refuses, with a warning each time.
  fs.writeFileSync(path.join(dirs.home, '.zshrc'), `${line}unsetopt BG_NICE\n`);
}

export function runDirs(dir: string): RunDirs {
  return {
    dir,
    repo: path.join(dir, 'repo'),
    home: path.join(dir, 'home'),
    tmp: path.join(dir, 'tmp'),
  };
}

/** A command to start, with its environment. */
export interface Launch {
  file: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

export interface LaunchOptions {
  prompt: string;
  model?: string;
  /** The `PORT` the agent's own runs of the app get. */
  port: number;
  /** Claude Code's OAuth token. */
  token?: string;
}

/** The real file of a program on `PATH`, past version-manager shims, which look in `HOME`. */
function which(program: string): string | undefined {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const file = path.join(dir, program);
    if (!dir.includes(`${path.sep}shims`) && fs.existsSync(file)) {
      return fs.realpathSync(file);
    }
  }
  return undefined;
}

function need(program: string): string {
  const file = which(program);
  if (!file) {
    throw new Error(`build-eval: ${program} is not on PATH`);
  }
  return file;
}

/**
 * The folder of the `pnpm` the developer runs, as a binary that needs no shim: the version
 * `pnpm --version` reports, from asdf's installs or a folder on `PATH`.
 */
function pnpmDir(): string {
  const version = execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim();
  const candidates = [
    path.join(os.homedir(), '.asdf/installs/pnpm', version, 'bin'),
    ...(process.env.PATH ?? '').split(path.delimiter).filter((dir) => !dir.includes('shims')),
  ];
  for (const dir of candidates) {
    const file = path.join(dir, 'pnpm');
    if (!fs.existsSync(file)) {
      continue;
    }
    try {
      if (execFileSync(file, ['--version'], { encoding: 'utf8' }).trim() === version) {
        return dir;
      }
    } catch {
      // not a pnpm that runs on its own
    }
  }
  throw new Error(`build-eval: pnpm ${version} is only reachable through a shim`);
}

/** `PATH` for an agent and what it runs: the real pnpm, this Node.js, and the system's tools. */
export function agentPath(): string {
  // pnpm first: a Node.js install may carry an older pnpm of its own.
  return [
    pnpmDir(),
    path.dirname(process.execPath),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ].join(path.delimiter);
}

/** What every agent's environment has: a home, a temp folder and caches inside the run. */
function baseEnv(dirs: RunDirs, port: number): Record<string, string> {
  const cache = path.join(dirs.tmp, 'cache');
  return {
    PATH: agentPath(),
    SHELL: '/bin/zsh',
    LANG: 'en_US.UTF-8',
    HOME: dirs.home,
    TMPDIR: `${dirs.tmp}/`,
    XDG_CACHE_HOME: cache,
    XDG_STATE_HOME: path.join(dirs.tmp, 'state'),
    XDG_DATA_HOME: path.join(dirs.tmp, 'data'),
    XDG_CONFIG_HOME: path.join(dirs.tmp, 'config'),
    npm_config_cache: path.join(cache, 'npm'),
    npm_config_update_notifier: 'false',
    pnpm_config_update_notifier: 'false',
    // pnpm checks the install before a script by locking its store, which is outside the run.
    pnpm_config_verify_deps_before_run: 'false',
    COREPACK_HOME: path.join(cache, 'corepack'),
    PORT: String(port),
  };
}

/** The developer's own instructions, which Claude Code finds through their real home. */
function claudeMdExcludes(): string[] {
  const realHome = os.homedir();
  const excludes = [`${realHome}/.claude/**`];
  for (const link of [`${realHome}/.claude/CLAUDE.md`, `${realHome}/.claude/rules`]) {
    try {
      excludes.push(`${path.dirname(fs.readlinkSync(link))}/**`);
    } catch {
      // not a link
    }
  }
  return excludes;
}

/** The developer's sign-ins and instructions, which nothing an agent runs may read. */
export function privatePaths(): string[] {
  const realHome = os.homedir();
  return [
    '.claude', '.claude.json', '.codex/auth.json', '.agents', '.ssh', '.aws', '.config', '.npmrc',
    'Library/CloudStorage', 'Library/Keychains',
  ].map((name) => path.join(realHome, name)); // oxfmt-ignore
}

/** This checkout and the main one, which hold the eval's graders and earlier runs' results. */
function checkouts(): string[] {
  const here = path.join(import.meta.dirname, '../../../..');
  const common = execFileSync(
    'git',
    ['-C', here, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
    {
      encoding: 'utf8',
    },
  ).trim();
  return [...new Set([fs.realpathSync(here), fs.realpathSync(path.dirname(common))])];
}

/**
 * What a run may not read outside its own folder: everything else in the work folder (the
 * template, the other runs, their outputs) and the checkouts. The folders above the run stay
 * readable, as finding the working directory needs them.
 */
export function walledOff(dirs: RunDirs): string[] {
  const runs = fs.realpathSync(path.dirname(dirs.dir));
  const work = path.dirname(runs);
  const others = (dir: string, keep: string) =>
    fs
      .readdirSync(dir)
      .filter((name) => name !== keep)
      .map((name) => path.join(dir, name));
  return [
    ...others(work, path.basename(runs)),
    ...others(runs, path.basename(dirs.dir)),
    ...checkouts(),
  ];
}

/** Claude Code's settings for a run: the Bash sandbox on, strict, and no network but localhost. */
export function claudeSettings(dirs: RunDirs): Record<string, unknown> {
  return {
    claudeMdExcludes: claudeMdExcludes(),
    // The file tools write only in the repo. Their reads outside it ask, which `-p` refuses:
    // `blockReadsOutsideWorkingDirectories` would also take the sandbox's reads of the toolchain.
    permissions: { blockWritesOutsideWorkingDirectories: true },
    sandbox: {
      enabled: true,
      // Exit rather than run commands unsandboxed when the sandbox can't start.
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      // The repo is the working directory; the caches and temp files are under `tmp`.
      filesystem: {
        allowWrite: [dirs.tmp],
        denyRead: walledOff(dirs),
      },
      // What a command could find of the developer's own, outside the run: never read.
      credentials: {
        envVars: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', mode: 'deny' }],
        files: privatePaths().map((file) => ({ path: file, mode: 'deny' })),
      },
      network: {
        allowedDomains: [],
        // Refuse other hosts instead of asking: nobody is there to answer in `-p`.
        strictAllowlist: true,
        allowLocalBinding: true,
      },
    },
  };
}

export function claudeLaunch(dirs: RunDirs, options: LaunchOptions): Launch {
  if (!options.token) {
    throw new Error('build-eval: Claude Code needs a token');
  }
  return {
    file: need('claude'),
    args: [
      '-p', options.prompt,
      '--model', options.model ?? 'sonnet',
      '--output-format', 'stream-json',
      '--verbose',
      '--no-session-persistence',
      '--max-turns', '400',
      '--permission-mode', 'acceptEdits',
      '--settings', JSON.stringify(claudeSettings(dirs)),
      '--allowedTools', 'Skill', 'Bash',
      '--disallowedTools', 'WebFetch', 'WebSearch', 'Agent', 'Task',
    ], // oxfmt-ignore
    cwd: dirs.repo,
    env: {
      ...baseEnv(dirs, options.port),
      CLAUDE_CONFIG_DIR: path.join(dirs.home, '.claude-config'),
      CLAUDE_CODE_OAUTH_TOKEN: options.token,
      DISABLE_AUTOUPDATER: '1',
    },
  };
}

/**
 * Codex's config for a run: no memories, plugins, apps, browser, subagents or web search, and a
 * permission profile for what it runs: reads anywhere but the developer's own files, the other
 * runs and the checkouts, writes in the workspace and the temp folder, and a network proxy that lets nothing out but localhost, so
 * the app can listen on its port and be called there.
 */
export function codexConfig(dirs: RunDirs): string {
  const denied = [...privatePaths(), ...walledOff(dirs)]
    .map((file) => `${JSON.stringify(file)} = "deny"`)
    .join('\n');
  return `approval_policy = "never"
default_permissions = "eval"
web_search = "disabled"

[features]
network_proxy = true
memories = false
plugins = false
apps = false
browser_use = false
computer_use = false
in_app_browser = false
multi_agent = false

[memories]
use_memories = false
generate_memories = false

[permissions.eval.filesystem]
":root" = "read"
":tmpdir" = "write"
${denied}

[permissions.eval.filesystem.":workspace_roots"]
"." = "write"

[permissions.eval.network]
enabled = true
allow_local_binding = true

[permissions.eval.network.domains]
"localhost" = "allow"
"127.0.0.1" = "allow"
`;
}

export function codexHome(dirs: RunDirs): string {
  return path.join(dirs.home, '.codex');
}

/** Makes Codex's home: `auth.json` a link to the developer's, never a copy. */
export function prepareCodexHome(dirs: RunDirs): void {
  const home = codexHome(dirs);
  fs.mkdirSync(home, { recursive: true });
  const auth = path.join(home, 'auth.json');
  if (!fs.existsSync(auth)) {
    fs.symlinkSync(path.join(os.homedir(), '.codex/auth.json'), auth);
  }
  fs.writeFileSync(path.join(home, 'config.toml'), codexConfig(dirs));
}

/** Whether Codex's `auth.json` is still the link: a sign-in it renewed must not land in the run. */
export function codexAuthIsLink(dirs: RunDirs): boolean {
  return fs.lstatSync(path.join(codexHome(dirs), 'auth.json')).isSymbolicLink();
}

export function codexLaunch(dirs: RunDirs, options: LaunchOptions): Launch {
  return {
    file: need('codex'),
    args: [
      'exec',
      '--json',
      '--strict-config',
      '--ephemeral',
      '-C', dirs.repo,
      ...(options.model ? ['--model', options.model] : []),
      options.prompt,
    ], // oxfmt-ignore
    cwd: dirs.repo,
    env: { ...baseEnv(dirs, options.port), CODEX_HOME: codexHome(dirs) },
  };
}
