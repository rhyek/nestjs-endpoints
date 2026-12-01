// The transcript parsers over event streams written here, in the shapes Claude Code's
// `stream-json` and Codex's `exec --json` print, against a repo whose skill is a link into the
// installed package, as `skills sync` leaves it.
//
//   node --test maintenance/scripts/agent-eval/build-eval/*.spec.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  claudeSteps,
  codexSteps,
  gradeTranscript,
  shellStep,
  tokens,
  unwrapShell,
} from './transcript.ts';

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-')));
after(() => fs.rmSync(base, { recursive: true, force: true }));

/** A repo with the package installed in `apps/api` and the skill linked at the root. */
const root = path.join(base, 'repo');
const copy = path.join(root, 'node_modules/.pnpm/nestjs-endpoints@1/node_modules/nestjs-endpoints');
const skillDir = path.join(
  root,
  'apps/api/node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints',
);
for (const file of [
  'SKILL.md',
  'docs/llms.txt',
  'docs/ai/playbook.md',
  'docs/guide/architecture.md',
  'docs/guide/routers.md',
]) {
  fs.mkdirSync(path.dirname(path.join(copy, 'agent-skills/nestjs-endpoints', file)), {
    recursive: true,
  });
  fs.writeFileSync(path.join(copy, 'agent-skills/nestjs-endpoints', file), file);
}
fs.mkdirSync(path.join(root, 'apps/api/node_modules'), { recursive: true });
fs.symlinkSync(
  path.relative(path.join(root, 'apps/api/node_modules'), copy),
  path.join(root, 'apps/api/node_modules/nestjs-endpoints'),
);
fs.mkdirSync(path.join(root, '.claude/skills'), { recursive: true });
fs.symlinkSync(
  '../../apps/api/node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints',
  path.join(root, '.claude/skills/nestjs-endpoints'),
);
fs.mkdirSync(path.join(root, '.agents'), { recursive: true });
fs.symlinkSync('../.claude/skills', path.join(root, '.agents/skills'));
// oxfmt-ignore

function jsonl(name: string, events: unknown[]): string {
  const file = path.join(base, name);
  fs.writeFileSync(file, events.map((event) => JSON.stringify(event)).join('\n'));
  return file;
}

let ids = 0;
const use = (name: string, input: Record<string, unknown>) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id: `t${++ids}`, name, input }] },
});
const result = (id: string, content: string, error = false) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: error }] },
});

test('tokens joins quoted pieces, expands variables and sets redirections apart', () => {
  const vars = new Map([['D', '.claude/skills/x/docs']]);
  assert.deepEqual(tokens(`cat "$D"/llms.txt '$D'/b 2>&1 >/dev/null`, vars), {
    words: ['cat', '.claude/skills/x/docs/llms.txt', '$D/b'],
    outputs: ['/dev/null'],
  });
  assert.deepEqual(tokens(`printf %s 'a > b' > 'src/x.ts'`, vars).outputs, ['src/x.ts']);
  assert.deepEqual(tokens('cat <<EOF', vars).words, ['cat']);
});

test('unwrapShell takes the script out of the zsh -lc Codex runs, with its quoting', () => {
  assert.equal(unwrapShell(`/bin/zsh -lc 'cat a.md'`), 'cat a.md');
  assert.equal(unwrapShell(`/bin/zsh -lc "cat x; rg -g '"'!lock'"' y"`), `cat x; rg -g '!lock' y`);
  assert.equal(unwrapShell(`/bin/zsh -lc "printf %s 'import x from '\\"'\\"'y'\\"'\\"';'"`), `printf %s 'import x from '"'"'y'"'"';'`);
  assert.equal(unwrapShell('ls -la'), 'ls -la');
}); // oxfmt-ignore

test('shellStep finds what a command reads and whether it writes a file of the repo', () => {
  const step = (command: string) => shellStep(root, root, command);
  assert.deepEqual(step(`sed -n '1,80p' docs/a.md; head -n 20 b.md`).reads, [path.join(root, 'docs/a.md'), path.join(root, 'b.md')]);
  assert.deepEqual(step(`rg -n 'router' src/x.ts`).reads, [path.join(root, 'src/x.ts')]);
  assert.deepEqual(step(`cd docs && cat llms.txt`).reads, [path.join(root, 'docs/llms.txt')]);
  assert.deepEqual(step('cat d/{a.md,b/c.md}').reads, [path.join(root, 'd/a.md'), path.join(root, 'd/b/c.md')]);
  assert.deepEqual(step('cd d\ncat a.md\ncd - >/dev/null\ncat b.md').reads, [path.join(root, 'd/a.md'), path.join(root, 'b.md')]);
  assert.deepEqual(step('for p in a b; do cat d/$p.md; done').reads, [path.join(root, 'd/a.md'), path.join(root, 'd/b.md')]);
  assert.equal(step(`cat > src/a.ts <<'EOF'\nx\nEOF`).writes, true);
  assert.equal(step(`pnpm build > "$TMPDIR/log" 2>&1`).writes, false);
  assert.equal(step('pnpm build > /tmp/log').writes, false);
  assert.equal(step(`sed -i '' 's/a/b/' src/x.ts`).writes, true);
  assert.equal(step('cp a.ts src/b.ts').writes, true);
  assert.equal(step('ls src | tee notes.txt').writes, true);
  assert.equal(step('cat a 2>&1 | head').writes, false);
}); // oxfmt-ignore

test('Claude Code: the skill, reads through the link, a cd kept only when the command passed', () => {
  ids = 0;
  const file = jsonl('claude.jsonl', [
    use('Skill', { skill: 'nestjs-endpoints' }),
    use('Bash', { command: 'cd apps && ls nope' }),
    result('t2', 'Exit code 1\nls: nope: No such file', true),
    use('Bash', { command: 'cd .claude/skills/nestjs-endpoints/docs && cat llms.txt ai/playbook.md' }),
    result('t3', '…'),
    use('Read', { file_path: path.join(root, 'apps/api/node_modules/nestjs-endpoints/agent-skills/nestjs-endpoints/docs/guide/routers.md') }),
    use('Write', { file_path: path.join(root, 'apps/api/src/endpoints/router.ts'), content: 'x' }),
    use('Read', { file_path: path.join(root, '.claude/skills/nestjs-endpoints/docs/guide/architecture.md') }),
  ]);
  const grade = gradeTranscript(claudeSteps(file, root), skillDir, false);
  assert.equal(grade.skill, true);
  assert.equal(grade.llms, true);
  assert.equal(grade.playbook, true);
  // read only after it wrote
  assert.equal(grade.architecture, false);
  assert.deepEqual(grade.otherPages, ['guide/routers.md']);
  assert.equal(grade.pagesInRun, 4);
  assert.equal(grade.wrote, true);
  assert.equal(grade.stepsBeforeWrite, 4);
}); // oxfmt-ignore

test('Codex: SKILL.md read through .agents, a docs folder in a variable, a write by printf', () => {
  const file = jsonl('codex.jsonl', [
    { type: 'thread.started' },
    { type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: 'I will read the docs.' } },
    { type: 'item.started', item: { id: 'i1', type: 'command_execution', command: `/bin/zsh -lc 'cat .agents/skills/nestjs-endpoints/SKILL.md'` } },
    { type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: `/bin/zsh -lc 'cat .agents/skills/nestjs-endpoints/SKILL.md'`, exit_code: 0 } },
    { type: 'item.started', item: { id: 'i2', type: 'command_execution', command: `/bin/zsh -lc 'D=.agents/skills/nestjs-endpoints/docs\ncat "$D"/llms.txt "$D"/ai/playbook.md "$D"/guide/architecture.md'` } },
    { type: 'item.started', item: { id: 'i3', type: 'command_execution', command: `/bin/zsh -lc "mkdir -p apps/api/src && printf %s 'x' > 'apps/api/src/a.ts'"` } },
    { type: 'item.completed', item: { id: 'i4', type: 'file_change', changes: [{ path: path.join(root, 'apps/api/src/b.ts'), kind: 'add' }] } },
  ]);
  const steps = codexSteps(file, root);
  assert.deepEqual(steps.map((step) => step.writes), [false, false, false, true, true]);
  const grade = gradeTranscript(steps, skillDir, true);
  assert.deepEqual([grade.skill, grade.llms, grade.playbook, grade.architecture], [true, true, true, true]);
  assert.equal(grade.stepsBeforeWrite, 2);
}); // oxfmt-ignore

test('Codex: a list of available skills is not the skill used', () => {
  const file = jsonl('codex-said.jsonl', [
    { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'Skills available: `imagegen` and `nestjs-endpoints`.' } },
    { type: 'item.completed', item: { id: 'b', type: 'agent_message', text: 'I am using the `nestjs-endpoints` skill.' } },
  ]);
  const steps = codexSteps(file, root);
  assert.equal(gradeTranscript(steps.slice(0, 1), skillDir, true).skill, false);
  assert.equal(gradeTranscript(steps, skillDir, true).skill, true);
}); // oxfmt-ignore
