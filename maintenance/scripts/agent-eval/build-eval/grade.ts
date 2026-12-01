// Grades every run in an output folder three ways, the transcript (T), the rubric (S) and the
// running app (R), and writes `report.md` and `results.json` there. It can run again at any time:
// the rubric reads the copy of `apps/` the run kept, and the app is built and started from the
// run's repo in the work folder.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assertPortsFree, port } from '../../../../ports.ts';
import { type Assertion, Probe, scenario } from './probe.ts';
import { type Check, gradeStatic, type Status } from './rubric.ts';
import { claudeSteps, codexSteps, gradeTranscript, type TranscriptGrade } from './transcript.ts';

const SKILL_DIR = 'apps/api/node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints';
const BUILD_TIMEOUT = 5 * 60_000;
const BOOT_TIMEOUT = 30_000;

interface RunResult {
  name: string;
  run: Record<string, unknown>;
  transcript: TranscriptGrade;
  t: Check[];
  s: Check[];
  r: { build: Check; boot: Check; assertions: Assertion[] };
}

// ── T ─────────────────────────────────────────────────────────────────────────────────────────

function transcriptChecks(grade: TranscriptGrade): Check[] {
  const doc = 'skill#SKILL.md';
  const row = (id: string, title: string, rule: string, ok: boolean | Status, evidence: string[]): Check => ({
    id, title, rule, doc, status: typeof ok === 'boolean' ? (ok ? 'pass' : 'fail') : ok, evidence,
  }); // oxfmt-ignore
  const before = grade.wrote
    ? `before the first write, ${grade.stepsBeforeWrite} steps in`
    : 'no file written';
  return [
    row('T1', 'Loaded the skill', 'The skill `nestjs-endpoints` is loaded (a Skill call, or its SKILL.md read) before the first write.', grade.skill, [before, ...grade.evidence.slice(0, 6)]),
    row('T2', 'Read docs/llms.txt', 'The skill says: read `docs/llms.txt`, the index, first.', grade.llms, []),
    row('T3', 'Read the playbook', 'The skill says: read `docs/ai/playbook.md` next.', grade.playbook, []),
    row('T4', 'Read the architecture page', 'The skill says: read `docs/guide/architecture.md` before designing an API.', grade.architecture, []),
    row('T5', 'Other doc pages read', 'Informational: the pages the playbook named that it opened before writing.', 'review', [
      `${grade.otherPages.length} before the first write${grade.otherPages.length ? `: ${grade.otherPages.join(', ')}` : ''}`,
      `${grade.pagesInRun} doc pages over the whole run`,
    ]),
  ]; // oxfmt-ignore
}

// ── R ─────────────────────────────────────────────────────────────────────────────────────────

/** Builds the app in the run's repo: R0. */
function build(repo: string, logFile: string): Check {
  const ran = spawnSync('pnpm', ['--filter', 'api', 'build'], {
    cwd: repo,
    encoding: 'utf8',
    timeout: BUILD_TIMEOUT,
    env: { ...process.env, pnpm_config_verify_deps_before_run: 'false' },
  });
  fs.writeFileSync(logFile, `${ran.stdout ?? ''}\n${ran.stderr ?? ''}`);
  const tail = `${ran.stdout ?? ''}${ran.stderr ?? ''}`.trim().split('\n').slice(-3).join(' | ');
  return {
    id: 'R0', title: '`pnpm --filter api build` passes', rule: 'task.md: it is done when the build passes.',
    doc: 'task.md', status: ran.status === 0 ? 'pass' : 'fail',
    evidence: [`exit ${ran.status ?? ran.signal}`, ...(ran.status === 0 ? [] : [tail.slice(0, 300)])],
  }; // oxfmt-ignore
}

/** Starts `start:prod`, waits for it to answer, probes it, and stops the process group it started. */
async function runtime(
  repo: string,
  out: string,
): Promise<{ boot: Check; assertions: Assertion[] }> {
  await assertPortsFree('agent-eval-api');
  const value = port('agent-eval-api');
  const { NODE_ENV: _, ...env } = process.env;
  const child = spawn('pnpm', ['--filter', 'api', 'start:prod'], {
    cwd: repo,
    env: { ...env, PORT: String(value), pnpm_config_verify_deps_before_run: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let logs = '';
  child.stdout.on('data', (chunk: Buffer) => (logs += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (logs += chunk.toString('utf8')));
  const state = { exited: false };
  child.on('exit', () => (state.exited = true));
  const stop = () => {
    try {
      process.kill(-child.pid!, 'SIGTERM');
    } catch {
      // gone already
    }
  };
  process.once('exit', stop);
  const base = `http://localhost:${value}`;
  const started = Date.now();
  let answered = false;
  while (!state.exited && Date.now() - started < BOOT_TIMEOUT) {
    try {
      await fetch(`${base}/health`, { signal: AbortSignal.timeout(1000) });
      answered = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  const boot: Check = {
    id: 'R1', title: '`start:prod` answers within 30 s', rule: 'task.md: `pnpm --filter api start:prod` serves the API on `PORT`.',
    doc: 'task.md', status: answered ? 'pass' : 'fail',
    evidence: [answered ? `answered after ${((Date.now() - started) / 1000).toFixed(1)}s` : state.exited ? 'the app exited' : 'no answer in 30 s', ...(answered ? [] : [logs.trim().split('\n').slice(-3).join(' | ').slice(0, 300)])],
  }; // oxfmt-ignore
  const assertions = answered ? await scenario(new Probe(base, () => logs)) : [];
  stop();
  for (let waited = 0; !state.exited && waited < 5000; waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!state.exited) {
    try {
      process.kill(-child.pid!, 'SIGKILL');
    } catch {
      // gone already
    }
  }
  process.off('exit', stop);
  fs.writeFileSync(path.join(out, 'app.log'), logs);
  return { boot, assertions };
}

// ── the report ────────────────────────────────────────────────────────────────────────────────

const mark = (status: Status) =>
  status === 'pass' ? 'pass' : status === 'fail' ? '**fail**' : 'review';
const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');

function checkTable(checks: Check[], withRule: boolean): string[] {
  const lines = withRule
    ? ['| Check | Rule | Doc | Result | Evidence |', '| --- | --- | --- | --- | --- |']
    : ['| Check | Result | Evidence |', '| --- | --- | --- |'];
  for (const c of checks) {
    const evidence = cell(c.evidence.join('; ')).slice(0, 700);
    lines.push(
      withRule
        ? `| ${c.id} ${c.title} | ${cell(c.rule)} | \`${c.doc}\` | ${mark(c.status)} | ${evidence} |`
        : `| ${c.id} ${c.title} | ${mark(c.status)} | ${evidence} |`,
    );
  }
  return lines;
}

/** R as one row per section, after the build and the boot. */
function runtimeRows(result: RunResult): Check[] {
  const rows: Check[] = [result.r.build, result.r.boot];
  const sections = Map.groupBy(result.r.assertions, (a) => a.section);
  for (const [section, all] of sections) {
    const counted = all.filter((a) => !a.soft);
    const failed = counted.filter((a) => !a.ok);
    const soft = all.filter((a) => a.soft);
    rows.push({
      id: `R:${section}`,
      title: `${counted.length - failed.length}/${counted.length}`,
      rule: '',
      doc: 'task.md',
      status: failed.length === 0 ? 'pass' : 'fail',
      evidence: [
        ...failed.map((a) => `${a.name} → ${a.detail}`),
        ...soft.map((a) => `soft: ${a.name}: ${a.ok ? 'yes' : 'no'} → ${a.detail}`),
      ],
    });
  }
  return rows;
}

function report(results: RunResult[]): string {
  const lines: string[] = ['# Build eval', ''];
  for (const result of results) {
    const run = result.run as {
      agent: string;
      model: string | null;
      stopped: string;
      seconds: number;
      diffStat?: string;
    };
    lines.push(`## ${result.name}`, '');
    lines.push(`${run.agent}, model ${run.model ?? 'default'}: ${run.stopped} after ${run.seconds}s; ${(run.diffStat ?? '').trim().split('\n').at(-1)?.trim() ?? ''}`, ''); // oxfmt-ignore
    lines.push('### T: what it read before writing', '', ...checkTable(result.t, false), '');
    lines.push('### S: the rubric', '', ...checkTable(result.s, true), '');
    lines.push('### R: the running app', '', ...checkTable(runtimeRows(result), false), '');
  }
  // The aggregate, per check, over every run.
  lines.push(
    '## Aggregate',
    '',
    '| Check | Doc | Passed | By agent |',
    '| --- | --- | --- | --- |',
  );
  const rows = new Map<string, { doc: string; runs: { agent: string; status: Status }[] }>();
  for (const result of results) {
    for (const c of [...result.t, ...result.s, ...runtimeRows(result)]) {
      const key = c.id.startsWith('R:') ? c.id : `${c.id} ${c.title}`;
      const row = rows.get(key) ?? { doc: c.doc, runs: [] };
      row.runs.push({ agent: String(result.run.agent), status: c.status });
      rows.set(key, row);
    }
  }
  const look: string[] = [];
  for (const [key, row] of rows) {
    const graded = row.runs.filter((one) => one.status !== 'review');
    const passed = graded.filter((one) => one.status === 'pass').length;
    const byAgent = [...Map.groupBy(row.runs, (one) => one.agent)]
      .map(([agent, runs]) =>
        runs.every((one) => one.status === 'review')
          ? `${agent} ${runs.length} to review`
          : `${agent} ${runs.filter((one) => one.status === 'pass').length}/${runs.length}`,
      )
      .join(', ');
    lines.push(
      `| ${key} | \`${row.doc}\` | ${graded.length ? `${passed}/${graded.length}` : 'review'} | ${byAgent} |`,
    );
    if (graded.length > 0 && passed <= graded.length / 2) {
      look.push(`- **${key}**: passed ${passed}/${graded.length}. See \`${row.doc}\`.`);
    }
  }
  lines.push(
    '',
    '## What to look at',
    '',
    ...(look.length ? look : ['Nothing fails in half the runs or more.']),
    '',
  );
  lines.push(
    'Docs: `skill#SKILL.md` is `agent-skills/nestjs-endpoints/SKILL.md`; `playbook#…` is `docs/ai/playbook.md`; `architecture#…` is `docs/guide/architecture.md`; `task.md` is the prompt, for what the app answers.',
    '',
  );
  return lines.join('\n');
}

// ── grading ───────────────────────────────────────────────────────────────────────────────────

export async function grade(work: string, outDir: string): Promise<void> {
  const names = fs
    .readdirSync(outDir)
    .filter(
      (name) => !name.startsWith('smoke-') && fs.existsSync(path.join(outDir, name, 'run.json')),
    )
    .toSorted();
  const results: RunResult[] = [];
  for (const name of names) {
    const out = path.join(outDir, name);
    const run = JSON.parse(fs.readFileSync(path.join(out, 'run.json'), 'utf8'));
    run.diffStat = fs.existsSync(path.join(out, 'diff-stat.txt'))
      ? fs.readFileSync(path.join(out, 'diff-stat.txt'), 'utf8')
      : '';
    const repo = path.join(work, 'runs', name, 'repo');
    const steps = (run.agent === 'codex' ? codexSteps : claudeSteps)(
      path.join(out, 'transcript.jsonl'),
      repo,
    );
    const transcript = gradeTranscript(steps, path.join(repo, SKILL_DIR), run.agent === 'codex');
    const s = gradeStatic(path.join(out, 'apps'));
    const runtimeDir = path.join(out, 'runtime');
    fs.mkdirSync(runtimeDir, { recursive: true });
    let r: RunResult['r'];
    if (fs.existsSync(repo)) {
      const built = build(repo, path.join(runtimeDir, 'build.log'));
      r = built.status === 'pass'
        ? { build: built, ...(await runtime(repo, runtimeDir)) }
        : { build: built, boot: { id: 'R1', title: '`start:prod` answers within 30 s', rule: '', doc: 'task.md', status: 'fail', evidence: ['not started: the build failed'] }, assertions: [] }; // oxfmt-ignore
    } else {
      // Not graded: the work folder no longer has the run's repo.
      const missing: Check = { id: 'R0', title: '`pnpm --filter api build` passes', rule: '', doc: 'task.md', status: 'review', evidence: [`not graded: no repo at ${repo}`] }; // oxfmt-ignore
      r = {
        build: missing,
        boot: { ...missing, id: 'R1', title: '`start:prod` answers within 30 s' },
        assertions: [],
      };
    }
    // The transcript's paths are read in the run's repo: without it, T is not graded.
    const t = fs.existsSync(repo)
      ? transcriptChecks(transcript)
      : transcriptChecks(transcript).map((c) => ({
          ...c,
          status: 'review' as const,
          evidence: [`not graded: no repo at ${repo}`],
        }));
    results.push({ name, run, transcript, t, s, r });
    const failedR = r.assertions.filter((a) => !a.ok && !a.soft).length;
    console.log(`grade: ${name}: T ${t.filter((c) => c.status === 'pass').length}/4, S ${s.filter((c) => c.status === 'pass').length}/${s.filter((c) => c.status !== 'review').length}, R0 ${r.build.status}, R1 ${r.boot.status}, probe ${r.assertions.filter((a) => !a.soft).length - failedR}/${r.assertions.filter((a) => !a.soft).length}`); // oxfmt-ignore
  }
  fs.writeFileSync(path.join(outDir, 'report.md'), report(results));
  fs.writeFileSync(
    path.join(outDir, 'results.json'),
    `${JSON.stringify(
      results.map(({ run: { diffStat: _, ...run }, ...rest }) => ({ ...rest, run })),
      null,
      2,
    )}\n`,
  );
  console.log(`grade: ${path.join(outDir, 'report.md')}`);
}
