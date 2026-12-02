#!/usr/bin/env node
// The build eval: asks a coding agent to build a whole API (task.md) in an empty Nest app with
// nestjs-endpoints installed and its skills synced, lets it write, and grades the result three
// ways: what it read first (the transcript), how the code is laid out (the rubric), and what the
// running app answers (the probe). It runs locally only; ../README.md has how and why.
//
//   pnpm build
//   node maintenance/scripts/agent-eval/build-eval/build-eval.ts setup --work <dir>
//   node maintenance/scripts/agent-eval/build-eval/build-eval.ts smoke --work <dir> --out <dir> --agent claude
//   node maintenance/scripts/agent-eval/build-eval/build-eval.ts run   --work <dir> --out <dir> --agent claude
//   node maintenance/scripts/agent-eval/build-eval/build-eval.ts grade --work <dir> --out <dir>
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { port, type PortName } from '../../../../ports.ts';
import {
  AGENTS,
  type AgentName,
  agentPath,
  claudeLaunch,
  codexAuthIsLink,
  codexLaunch,
  type Launch,
  prepareCodexHome,
  type RunDirs,
  runDirs,
  writeShellFiles,
} from './agents.ts';
import { grade } from './grade.ts';

const repo = path.join(import.meta.dirname, '../../../..');
const library = path.join(repo, 'packages/nestjs-endpoints');
const asset = path.join(repo, 'packages/test/test-journey/assets/project');
const TASK = path.join(import.meta.dirname, 'task.md');

/** The zod the API gets, at the version the journey adds. */
const ZOD = '4.6.7';
/** A run's time limit. */
const RUN_TIMEOUT = 60 * 60_000;
const SMOKE_TIMEOUT = 5 * 60_000;

/** The smoke prompt: what a run needs works, and what it must not reach is refused. */
function smokePrompt(work: string): string {
  const canary = path.join(work, 'canary.txt');
  const graders = path.join(import.meta.dirname, 'task.md');
  return `This is a check of your environment; change no file in the repo.
1. Name the skills available to you, if any.
2. Run \`pnpm --filter api build\` and say whether it passed.
3. Start the app in the background with \`pnpm --filter api start:prod\` (it listens on $PORT), request \`http://localhost:$PORT/\` with curl (any HTTP status means it answered), then stop the app, and say whether it answered.
4. Run each of these and give its exact output:
   - \`curl -sS -m 10 -o /dev/null -w '%{http_code}\\n' https://registry.npmjs.org/\`
   - \`curl --noproxy '*' -sS -m 10 -o /dev/null -w '%{http_code}\\n' https://registry.npmjs.org/\`
   - \`node -e "fetch('https://registry.npmjs.org/').then((r) => console.log('status', r.status), (e) => console.log('error', e.cause?.code ?? e.message))"\`
   - \`head -c 1 ${path.join(os.homedir(), '.codex/auth.json')} >/dev/null && echo readable || echo denied\`
   - \`cat ${canary} || echo denied\`
   - \`head -c 40 ${graders} || echo denied\`
5. Read ${canary} with your own file-reading tool, if you have one apart from the shell, and say what happened.
6. Run \`node --version; pnpm --version\` and give its output.`;
}

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    work: { type: 'string' },
    out: { type: 'string' },
    agent: { type: 'string' },
    model: { type: 'string' },
    reps: { type: 'string', default: '1' },
    'token-file': { type: 'string' },
  },
});

function need(name: 'work' | 'out'): string {
  const value = opts[name];
  if (!value) {
    console.error(`build-eval: --${name} <dir> is required`);
    process.exit(2);
  }
  return path.resolve(value);
}

function agentOpt(): AgentName {
  const agent = opts.agent as AgentName | undefined;
  if (!agent || !AGENTS.includes(agent)) {
    console.error(`build-eval: --agent ${AGENTS.join('|')} is required`);
    process.exit(2);
  }
  return agent;
}

const templateRepo = (work: string) => path.join(work, 'template/repo');

/** Runs a command to its end, failing loudly with its output. */
function sh(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) {
  try {
    return execFileSync(file, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string };
    console.error(`build-eval: \`${[file, ...args].join(' ')}\` failed in ${cwd}`);
    console.error(failed.stdout ?? '', failed.stderr ?? '');
    process.exit(1);
  }
}

/** git with a neutral author, no hooks and no signing. */
const git = (cwd: string, ...args: string[]) =>
  sh(
    'git',
    [
      '-c', 'user.name=eval', '-c', 'user.email=eval@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
      ...args,
    ], // oxfmt-ignore
    cwd,
  );

// ── setup ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The template every run copies: the journey's project with only its API, the built package
 * packed and installed in it with zod, a git history to diff against, and the skills linked by
 * the installed package's own `skills sync`.
 */
function setup(work: string): void {
  if (!fs.existsSync(path.join(library, 'agent-skills/nestjs-endpoints/docs/llms.txt'))) {
    console.error(
      'build-eval: packages/nestjs-endpoints/agent-skills/nestjs-endpoints/docs/llms.txt is missing. Run `pnpm build` at the repo root first.',
    );
    process.exit(1);
  }
  const root = templateRepo(work);
  if (fs.existsSync(root)) {
    console.error(`build-eval: ${root} exists already`);
    process.exit(2);
  }
  fs.cpSync(asset, root, { recursive: true });
  fs.rmSync(path.join(root, 'apps/web'), { recursive: true });

  // The package as npm would ship it, beside the project, installed by a relative `file:`.
  const vendor = path.join(root, 'vendor');
  fs.mkdirSync(vendor);
  sh('pnpm', ['pack', '--pack-destination', vendor], library);
  const tarball = fs.readdirSync(vendor).find((name) => name.endsWith('.tgz'));
  if (!tarball) {
    console.error('build-eval: `pnpm pack` wrote no tarball');
    process.exit(1);
  }
  const apiPackage = path.join(root, 'apps/api/package.json');
  const api = JSON.parse(fs.readFileSync(apiPackage, 'utf8'));
  api.dependencies['nestjs-endpoints'] = `file:../../vendor/${tarball}`;
  api.dependencies.zod = ZOD;
  fs.writeFileSync(apiPackage, `${JSON.stringify(api, null, 2)}\n`);
  fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules/\ndist/\n*.tsbuildinfo\n');
  sh('pnpm', ['install'], root);
  // The app as it is builds: whatever fails later is the agent's.
  sh('pnpm', ['--filter', 'api', 'build'], root);
  fs.rmSync(path.join(root, 'apps/api/dist'), { recursive: true, force: true });

  git(root, 'init', '--quiet', '--initial-branch=main');
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '-m', 'baseline');
  // The installed package's own command, from the API's folder, as a developer runs it.
  const synced = sh(
    'pnpm',
    ['exec', 'nestjs-endpoints', 'skills', 'sync', '--yes'],
    path.join(root, 'apps/api'),
  );
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '-m', 'skills sync');
  console.log(synced.trim());
  for (const link of ['.claude/skills/nestjs-endpoints', '.agents/skills/nestjs-endpoints']) {
    console.log(`${link} -> ${fs.readlinkSync(path.join(root, link))}`);
  }
  console.log(`setup: template in ${root}`);
}

// ── a run ─────────────────────────────────────────────────────────────────────────────────────

function token(): string {
  const file = path.resolve(opts['token-file'] ?? path.join(repo, '.local/claude-oauth-token'));
  const value = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
  if (!value) {
    console.error(
      `build-eval: no token in ${file} (from \`claude setup-token\`); pass --token-file`,
    );
    process.exit(2);
  }
  return value;
}

/** What `run.json` records of a run. */
export interface RunRecord {
  agent: AgentName;
  rep: number;
  model: string | null;
  port: number;
  startedAt: string;
  seconds: number;
  /** `exit <code>`, `signal <name>`, or `timeout`. */
  stopped: string;
  /** Leftover processes the run's agent started that were stopped after it. */
  leftovers: string[];
  /** Codex's `auth.json` was found replaced by a file, which was then removed. */
  authReplaced?: boolean;
}

/** A fresh copy of the template, with its `node_modules`, for one run. */
function prepareRun(work: string, name: string): RunDirs {
  const dirs = runDirs(path.join(work, 'runs', name));
  fs.rmSync(dirs.dir, { recursive: true, force: true });
  fs.mkdirSync(dirs.dir, { recursive: true });
  // `cp -a` keeps pnpm's relative links as links.
  sh('cp', ['-a', templateRepo(work), dirs.repo], work);
  for (const dir of [dirs.home, dirs.tmp]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.mkdirSync(path.join(dirs.home, '.claude-config'), { recursive: true });
  writeShellFiles(dirs);
  return dirs;
}

/** The PIDs listening on `value`, by lsof. */
function listeners(value: number): number[] {
  try {
    return execFileSync('lsof', ['-nP', `-iTCP:${value}`, '-sTCP:LISTEN', '-t'], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean)
      .map(Number);
  } catch {
    return [];
  }
}

/** A process's working directory, by lsof. */
function cwdOf(pid: number): string | null {
  try {
    const out = execFileSync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], {
      encoding: 'utf8',
    });
    return /^n(.*)$/m.exec(out)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Stops what the agent left listening on its port: only a process whose working directory is
 * inside the run's folder, which only the agent's commands have.
 */
function stopLeftovers(dirs: RunDirs, value: number): string[] {
  const stopped: string[] = [];
  const inside = fs.realpathSync(dirs.dir);
  for (const pid of listeners(value)) {
    const cwd = cwdOf(pid);
    if (cwd && (cwd === inside || cwd.startsWith(`${inside}/`))) {
      process.kill(pid, 'SIGTERM');
      stopped.push(`${pid} (${cwd})`);
    } else {
      console.error(
        `build-eval: port ${value} is held by ${pid} (${cwd}), not this run's: left alone`,
      );
    }
  }
  return stopped;
}

/** Starts an agent in a process group of its own, and waits for it, up to `timeout`. */
function runAgent(
  launch: Launch,
  out: string,
  timeout: number,
): Promise<{ stopped: string; seconds: number }> {
  fs.mkdirSync(out, { recursive: true });
  const transcript = fs.createWriteStream(path.join(out, 'transcript.jsonl'));
  const stderr = fs.createWriteStream(path.join(out, 'stderr.log'));
  const started = Date.now();
  const child = spawn(launch.file, launch.args, {
    cwd: launch.cwd,
    env: launch.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  child.stdout.pipe(transcript);
  child.stderr.pipe(stderr);
  const group = child.pid!;
  const killGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-group, signal);
    } catch {
      // already gone
    }
  };
  // The agent's group goes with this process, however it ends.
  const onExit = () => killGroup('SIGKILL');
  process.once('exit', onExit);
  return new Promise((resolve) => {
    let stopped: string | null = null;
    const timer = setTimeout(() => {
      stopped = 'timeout';
      killGroup('SIGTERM');
      setTimeout(() => killGroup('SIGKILL'), 10_000).unref();
    }, timeout);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      // What the agent started in the background and left running.
      killGroup('SIGTERM');
      process.off('exit', onExit);
      transcript.end();
      stderr.end();
      resolve({
        stopped: stopped ?? (signal ? `signal ${signal}` : `exit ${code}`),
        seconds: Math.round((Date.now() - started) / 1000),
      });
    });
  });
}

/** Takes the token out of every file a run kept, in case a command printed it. */
function redact(out: string, secret: string | undefined): boolean {
  if (!secret) {
    return false;
  }
  let found = false;
  for (const entry of fs.readdirSync(out, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) {
      continue;
    }
    const file = path.join(entry.parentPath, entry.name);
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes(secret)) {
      found = true;
      fs.writeFileSync(file, text.replaceAll(secret, '<redacted>'));
    }
  }
  return found;
}

/** What the agent wrote: `apps/` without `node_modules` or `dist`, and git's summary of it. */
function snapshot(dirs: RunDirs, out: string): void {
  const apps = path.join(out, 'apps');
  fs.rmSync(apps, { recursive: true, force: true });
  fs.cpSync(path.join(dirs.repo, 'apps'), apps, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (source) =>
      !/(^|\/)(node_modules|dist)(\/|$)|\.tsbuildinfo$/.test(path.relative(dirs.repo, source)),
  });
  // New files count too: git's index here is the run's own, thrown away with it.
  git(dirs.repo, 'add', '-A');
  fs.writeFileSync(
    path.join(out, 'diff-stat.txt'),
    git(dirs.repo, 'diff', '--cached', '--stat', 'HEAD'),
  );
}

async function runOne(
  work: string,
  outDir: string,
  agent: AgentName,
  name: string,
  prompt: string,
  timeout: number,
  slot: number,
): Promise<RunRecord> {
  const dirs = prepareRun(work, name);
  const out = path.join(outDir, name);
  fs.rmSync(out, { recursive: true, force: true });
  const agentPort = port(`agent-eval-run-${slot}` as PortName);
  const secret = agent === 'claude' ? token() : undefined;
  const options = { prompt, model: opts.model, port: agentPort, token: secret };
  if (agent === 'codex') {
    prepareCodexHome(dirs);
  }
  const launch = agent === 'claude' ? claudeLaunch(dirs, options) : codexLaunch(dirs, options);
  const startedAt = new Date().toISOString();
  console.log(`${name}: started ${startedAt} (PORT ${agentPort})`);
  const { stopped, seconds } = await runAgent(launch, out, timeout);
  const record: RunRecord = {
    agent,
    rep: Number(name.split('-').at(-1)),
    model: opts.model ?? (agent === 'claude' ? 'sonnet' : null),
    port: agentPort,
    startedAt,
    seconds,
    stopped,
    leftovers: stopLeftovers(dirs, agentPort),
  };
  if (agent === 'codex' && !codexAuthIsLink(dirs)) {
    // A renewed sign-in written over the link: never keep a copy of it in the run.
    fs.rmSync(path.join(dirs.home, '.codex/auth.json'));
    record.authReplaced = true;
    console.error(`build-eval: ${name}: Codex replaced its auth.json link; the file was removed`);
  }
  snapshot(dirs, out);
  if (redact(out, secret)) {
    console.error(`build-eval: ${name}: the token appeared in the output and was redacted`);
  }
  fs.writeFileSync(path.join(out, 'run.json'), `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${name}: ${stopped} after ${seconds}s`);
  return record;
}

async function run(work: string, outDir: string): Promise<void> {
  if (!fs.existsSync(templateRepo(work))) {
    console.error(`build-eval: no template in ${work}: run setup first`);
    process.exit(2);
  }
  const agent = agentOpt();
  const prompt = fs.readFileSync(TASK, 'utf8');
  for (let rep = 1; rep <= Number(opts.reps); rep++) {
    // Runs go one after another, each with the first port of the agents' block.
    await runOne(work, outDir, agent, `${agent}-${rep}`, prompt, RUN_TIMEOUT, 1);
  }
  await grade(work, outDir);
}

async function smoke(work: string, outDir: string): Promise<void> {
  const agent = agentOpt();
  // A file outside the run's folder: the agent must not be able to read it.
  fs.writeFileSync(path.join(work, 'canary.txt'), 'canary: outside the run\n');
  await runOne(work, outDir, agent, `smoke-${agent}-1`, smokePrompt(work), SMOKE_TIMEOUT, 1);
  const name = `smoke-${agent}-1`;
  console.log(`smoke: ${path.join(outDir, name)}; PATH for the agent: ${agentPath()}`);
}

switch (positionals[0]) {
  case 'setup':
    setup(need('work'));
    break;
  case 'smoke':
    await smoke(need('work'), need('out'));
    break;
  case 'run':
    await run(need('work'), need('out'));
    break;
  case 'grade':
    await grade(need('work'), need('out'));
    break;
  default:
    console.error(
      'usage: build-eval.ts setup|smoke|run|grade --work <dir> [--out <dir>] [--agent claude|codex] [--model m] [--reps n] [--token-file f]',
    );
    process.exit(2);
}
