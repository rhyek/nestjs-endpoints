// What an agent did, read from its event stream: Claude Code's `stream-json` and Codex's
// `exec --json`, each turned into the same list of steps, and what it read before it first wrote
// a file of the repo (the T checks).
import fs from 'node:fs';
import path from 'node:path';
import { segments } from '../guard.ts';

/** One thing the agent did. */
export interface Step {
  /** Files it read, absolute, as it named them (not yet past links). */
  reads: string[];
  /** Whether it wrote a file of the repo. */
  writes: boolean;
  /** The skill it loaded with a tool, if it did. */
  skill?: string;
  /** What it said, for an agent that reports a skill in words. */
  said?: string;
  /** A short description, for the report's evidence. */
  label: string;
}

function lines(file: string): unknown[] {
  if (!fs.existsSync(file)) {
    return [];
  }
  const events: unknown[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    try {
      events.push(JSON.parse(line));
    } catch {
      // a partial last line
    }
  }
  return events;
}

// ── shell commands ────────────────────────────────────────────────────────────────────────────

/** Programs whose file arguments are files they read. */
const READERS = new Set(['cat', 'head', 'tail', 'less', 'more', 'bat', 'nl', 'view']);
/** Programs whose first argument is a script or a pattern, and whose other arguments are files. */
const SCRIPTED = new Set(['sed', 'awk', 'grep', 'egrep', 'rg']);
/** Programs that write the files they name last. */
const WRITERS = new Set(['cp', 'mv', 'touch', 'install', 'ln']);
/** Shell keywords a segment can start with, before its command. */
const KEYWORDS = new Set(['then', 'else', 'do', 'if', 'elif', 'while', 'until', '!', 'time']);

/** A command line's words as a POSIX shell reads them: quotes taken off, pieces joined. */
export function shellWords(command: string): string[] {
  const words: string[] = [];
  let word: string | null = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (c === "'") {
      const end = command.indexOf("'", i + 1);
      word = (word ?? '') + command.slice(i + 1, end === -1 ? undefined : end);
      i = end === -1 ? command.length : end;
    } else if (c === '"') {
      word ??= '';
      for (i++; i < command.length && command[i] !== '"'; i++) {
        if (command[i] === '\\' && /["\\$`\n]/.test(command[i + 1] ?? '')) {
          i++;
        }
        word += command[i];
      }
    } else if (c === '\\') {
      word = (word ?? '') + (command[i + 1] ?? '');
      i++;
    } else if (/\s/.test(c)) {
      if (word !== null) {
        words.push(word);
      }
      word = null;
    } else {
      word = (word ?? '') + c;
    }
  }
  if (word !== null) {
    words.push(word);
  }
  return words;
}

/** The script of `zsh -lc …`, as Codex wraps every command. */
export function unwrapShell(command: string): string {
  const words = shellWords(command);
  const at = words.findIndex((word) => /^-l?c$/.test(word));
  return at > 0 && /(^|\/)(zsh|bash|sh)$/.test(words[at - 1]!) && words[at + 1] !== undefined
    ? words[at + 1]!
    : command;
}

/**
 * A path-like word with its `{a,b}` groups expanded, innermost first. A word with spaces in it
 * was quoted (code a command writes, say) and is left as it is, and so is one that would expand
 * past a few dozen words.
 */
export function expandBraces(word: string): string[] {
  const match = /\{([^{}\s]*,[^{}\s]*)\}/.exec(word);
  if (!match || /\s/.test(word) || (word.match(/,/g)?.length ?? 0) > 12) {
    return [word];
  }
  const before = word.slice(0, match.index);
  const after = word.slice(match.index + match[0].length);
  return match[1]!.split(',').flatMap((part) => expandBraces(`${before}${part}${after}`));
}

/** `for x in a b; do …; done`, written out once per item, so the files it names are seen. */
function unrollLoops(script: string): string {
  return script.replaceAll(
    /\bfor\s+(\w+)\s+in\s+([^;\n]+?)\s*[;\n]\s*do\s+([\s\S]*?)\s*[;\n]\s*done\b/g,
    (_, name: string, list: string, body: string) =>
      list
        .trim()
        .split(/\s+/)
        .map((item) => body.replaceAll(new RegExp(`\\$\\{?${name}\\}?`, 'g'), item))
        .join('\n'),
  );
}

/**
 * A segment's words as the shell reads them, quotes taken off and `$name` / `${name}` replaced
 * from `vars`, apart from its redirections: `outputs` are the files `>` and `>>` write.
 */
export function tokens(
  segment: string,
  vars: Map<string, string>,
): { words: string[]; outputs: string[] } {
  const words: string[] = [];
  const outputs: string[] = [];
  let word: string | null = null;
  let redirect: 'out' | 'in' | null = null;
  const push = () => {
    if (word !== null) {
      if (redirect === 'out') {
        outputs.push(word);
      } else if (redirect === null) {
        words.push(word);
      }
      redirect = null;
    }
    word = null;
  };
  const variable = (at: number): [string, number] => {
    const braced = /^\{(\w+)\}/.exec(segment.slice(at + 1));
    const bare = /^\w+/.exec(segment.slice(at + 1));
    const name = braced?.[1] ?? bare?.[0];
    if (!name) {
      return ['$', at];
    }
    const length = braced ? braced[0].length : name.length;
    return [vars.get(name) ?? segment.slice(at, at + 1 + length), at + length];
  };
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i]!;
    if (c === "'") {
      const end = segment.indexOf("'", i + 1);
      word = (word ?? '') + segment.slice(i + 1, end === -1 ? undefined : end);
      i = end === -1 ? segment.length : end;
    } else if (c === '"') {
      word ??= '';
      for (i++; i < segment.length && segment[i] !== '"'; i++) {
        if (segment[i] === '\\' && /["\\$`]/.test(segment[i + 1] ?? '')) {
          word += segment[++i];
        } else if (segment[i] === '$') {
          const [value, last] = variable(i);
          word += value;
          i = last;
        } else {
          word += segment[i];
        }
      }
    } else if (c === '\\') {
      word = (word ?? '') + (segment[i + 1] ?? '');
      i++;
    } else if (c === '$') {
      const [value, last] = variable(i);
      word = (word ?? '') + value;
      i = last;
    } else if (c === '>' || c === '<') {
      // A descriptor before it (`2>`, `&>`) is part of the operator.
      if (word !== null && /^(\d+|&)$/.test(word)) {
        word = null;
      }
      push();
      while (segment[i + 1] === c) {
        i++;
      }
      if (segment[i + 1] === '&') {
        // `2>&1`: into another descriptor, no file
        i++;
        while (/[\d-]/.test(segment[i + 1] ?? '')) {
          i++;
        }
        continue;
      }
      if (segment[i + 1] === '|') {
        i++;
      }
      redirect = c === '>' ? 'out' : 'in';
    } else if (/\s/.test(c)) {
      push();
    } else {
      word = (word ?? '') + c;
    }
  }
  push();
  return { words, outputs };
}

/** Whether a word names a file of the repo: not a flag, nothing left unexpanded, inside `root`. */
function inRepo(root: string, cwd: string, word: string): string | null {
  if (!word || word.startsWith('-') || word.includes('$') || word === '/dev/null') {
    return null;
  }
  const file = path.resolve(cwd, word);
  return file === root || file.startsWith(`${root}${path.sep}`) ? file : null;
}

/**
 * What a shell command reads and writes. `cwd` is where it starts; the result's `cwd` is where a
 * `cd` at its top level left it, which Claude Code keeps for the next command.
 */
export function shellStep(
  root: string,
  cwd: string,
  command: string,
): { reads: string[]; writes: boolean; cwd: string } {
  const vars = new Map<string, string>();
  const reads: string[] = [];
  let writes = false;
  let here = cwd;
  let previous = cwd;
  const script = unrollLoops(command);
  const parts = segments(script) ?? script.split(/[;&|\n]+/);
  for (const segment of parts) {
    const parsed = tokens(segment, vars);
    // A redirection of output into a file of the repo writes it; `2>&1` and `/dev/null` don't.
    writes ||= parsed.outputs.some((target) => inRepo(root, here, target) !== null);
    // Brace expansion, as zsh and bash do it: `docs/{a,b}.md` is two words.
    let words = parsed.words.flatMap(expandBraces);
    while (words.length > 0 && KEYWORDS.has(words[0]!)) {
      words = words.slice(1);
    }
    // `name=value` alone sets a variable for the words after it.
    while (words.length > 0 && /^\w+=/.test(words[0]!)) {
      const [name, ...value] = words[0]!.split('=');
      vars.set(name!, value.join('='));
      words = words.slice(1);
    }
    const [head, ...args] = words;
    if (!head) {
      continue;
    }
    const program = path.basename(head);
    if (program === 'cd') {
      const target = args[0] === '-' ? previous : path.resolve(here, args[0] ?? root);
      previous = here;
      here = target;
    } else if (READERS.has(program)) {
      const files = args.filter(
        (arg, at) => !arg.startsWith('-') && !/^-[nc]$/.test(args[at - 1] ?? ''),
      );
      reads.push(
        ...files.filter((arg) => !arg.includes('$')).map((arg) => path.resolve(here, arg)),
      );
    } else if (SCRIPTED.has(program)) {
      if (program === 'sed' && args.some((arg) => /^(-i|--in-place)/.test(arg))) {
        writes = true;
        continue;
      }
      const given = args.some((arg) => arg === '-e' || arg === '-f' || arg === '--regexp');
      const positional = args.filter(
        (arg, at) =>
          !arg.startsWith('-') && !/^-(e|f|m|A|B|C|g|t|-glob|-type)$/.test(args[at - 1] ?? ''),
      );
      const files = given ? positional : positional.slice(1);
      reads.push(
        ...files.filter((arg) => !arg.includes('$')).map((arg) => path.resolve(here, arg)),
      );
    } else if (program === 'tee') {
      writes ||= args.some((arg) => inRepo(root, here, arg) !== null);
    } else if (WRITERS.has(program)) {
      const target = args.filter((arg) => !arg.startsWith('-')).at(-1);
      writes ||= target !== undefined && inRepo(root, here, target) !== null;
    }
  }
  return { reads, writes, cwd: here };
}

// ── the two event streams ────────────────────────────────────────────────────────────────────

interface ClaudePart {
  type?: string;
  name?: string;
  input?: Record<string, unknown>;
}

const EDITS = /^(Write|Edit|MultiEdit|NotebookEdit)$/;

/** The tool calls whose result was an error: a command that exited with another code than 0. */
function failedCalls(events: { type?: string; message?: { content?: unknown } }[]): Set<string> {
  const failed = new Set<string>();
  for (const event of events) {
    const content = event.type === 'user' ? event.message?.content : undefined;
    for (const part of (Array.isArray(content) ? content : []) as {
      type?: string;
      tool_use_id?: string;
      is_error?: boolean;
      content?: unknown;
    }[]) {
      const text =
        typeof part.content === 'string' ? part.content : JSON.stringify(part.content ?? '');
      if (
        part.type === 'tool_result' &&
        part.tool_use_id &&
        (part.is_error || /^"?Exit code [1-9]/.test(text))
      ) {
        failed.add(part.tool_use_id);
      }
    }
  }
  return failed;
}

/**
 * Claude Code's `stream-json`: each `tool_use` of an assistant message is a step. Its Bash keeps
 * the folder a command `cd`s to for the next one, when the command succeeded.
 */
export function claudeSteps(file: string, root: string): Step[] {
  const steps: Step[] = [];
  let cwd = root;
  const events = lines(file) as { type?: string; message?: { content?: unknown } }[];
  const failed = failedCalls(events);
  for (const event of events) {
    const content = event.type === 'assistant' ? event.message?.content : undefined;
    for (const part of (Array.isArray(content) ? content : []) as ClaudePart[]) {
      if (part.type === 'text' && typeof (part as { text?: unknown }).text === 'string') {
        steps.push({
          reads: [],
          writes: false,
          said: (part as { text: string }).text,
          label: 'said',
        });
      }
      if (part.type !== 'tool_use') {
        continue;
      }
      const input = part.input ?? {};
      const name = part.name ?? '';
      const target = typeof input.file_path === 'string' ? input.file_path : '';
      if (name === 'Read') {
        steps.push({ reads: [path.resolve(cwd, target)], writes: false, label: `Read ${target}` });
      } else if (EDITS.test(name)) {
        const inside = inRepo(root, cwd, target) !== null;
        steps.push({ reads: [], writes: inside, label: `${name} ${target}` });
      } else if (name === 'Skill') {
        const skill = typeof input.skill === 'string' ? input.skill : '';
        steps.push({ reads: [], writes: false, skill, label: `Skill ${skill}` });
      } else if (name === 'Bash' && typeof input.command === 'string') {
        const step = shellStep(root, cwd, input.command);
        const id = (part as { id?: string }).id;
        if (!(id && failed.has(id))) {
          cwd = step.cwd;
        }
        steps.push({
          reads: step.reads,
          writes: step.writes,
          label: `Bash ${input.command.slice(0, 120)}`,
        });
      } else {
        steps.push({ reads: [], writes: false, label: name });
      }
    }
  }
  return steps;
}

interface CodexItem {
  id?: string;
  type?: string;
  command?: string;
  text?: string;
  changes?: { path?: string; kind?: string }[];
}

/**
 * Codex's `exec --json`: each item is a step, taken once, when it first appears. A command runs in
 * the workspace's root, where `-C` started it.
 */
export function codexSteps(file: string, root: string): Step[] {
  const steps: Step[] = [];
  const seen = new Set<string>();
  for (const event of lines(file) as { type?: string; item?: CodexItem }[]) {
    const item = event.item;
    if (!item || !/^item\.(started|completed)$/.test(event.type ?? '')) {
      continue;
    }
    if (item.id && seen.has(item.id)) {
      continue;
    }
    if (item.id) {
      seen.add(item.id);
    }
    if (item.type === 'command_execution' && item.command) {
      const script = unwrapShell(item.command);
      const step = shellStep(root, root, script);
      steps.push({ reads: step.reads, writes: step.writes, label: `$ ${script.slice(0, 120)}` });
    } else if (item.type === 'file_change') {
      const changed = (item.changes ?? []).map((change) => change.path ?? '');
      steps.push({
        reads: [],
        writes: changed.some((one) => inRepo(root, root, one) !== null),
        label: `patch ${changed.join(', ')}`,
      });
    } else if (item.type === 'agent_message' && item.text) {
      steps.push({ reads: [], writes: false, said: item.text, label: 'said' });
    }
  }
  return steps;
}

// ── the T checks ──────────────────────────────────────────────────────────────────────────────

export interface TranscriptGrade {
  /** T1 */
  skill: boolean;
  /** T2 */
  llms: boolean;
  /** T3 */
  playbook: boolean;
  /** T4 */
  architecture: boolean;
  /** T5: the other doc pages read before the first write, from the docs folder. */
  otherPages: string[];
  /** How many doc pages it read over the whole run. */
  pagesInRun: number;
  /** Whether it wrote a file of the repo at all, and after how many steps. */
  wrote: boolean;
  stepsBeforeWrite: number;
  /** What it did first, for the report. */
  evidence: string[];
}

function real(file: string): string | null {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
}

/** Codex naming the skill it follows: "I'll use the `nestjs-endpoints` skill". */
const SAYS_SKILL =
  /\b(use|using|follow|following|load|loading|apply|applying|consult|consulting)\b[^.\n]{0,30}`?nestjs-endpoints`?\s+skill\b/i;

/**
 * What the agent read before it first wrote a file of the repo, past every link. `skillDir` is
 * the skill's folder in the copy of the package the API installed.
 */
export function gradeTranscript(steps: Step[], skillDir: string, codex: boolean): TranscriptGrade {
  const skillReal = real(skillDir) ?? skillDir;
  const docs = path.join(skillReal, 'docs');
  const firstWrite = steps.findIndex((step) => step.writes);
  const before = firstWrite === -1 ? steps : steps.slice(0, firstWrite);
  const readBefore = new Set(
    before
      .flatMap((step) => step.reads)
      .map(real)
      .filter((f): f is string => f !== null),
  );
  const readAll = new Set(
    steps
      .flatMap((step) => step.reads)
      .map(real)
      .filter((f): f is string => f !== null),
  );
  const page = (file: string) => readBefore.has(path.join(docs, file));
  const loaded =
    before.some(
      (step) => step.skill === 'nestjs-endpoints' || step.skill === '/nestjs-endpoints',
    ) ||
    readBefore.has(path.join(skillReal, 'SKILL.md')) ||
    // Codex says in words which skill it follows.
    (codex && before.some((step) => SAYS_SKILL.test(step.said ?? '')));
  const known = new Set(['llms.txt', 'ai/playbook.md', 'guide/architecture.md']);
  const pages = (set: Set<string>) =>
    [...set]
      .filter((file) => file.startsWith(`${docs}${path.sep}`))
      .map((file) => path.relative(docs, file).split(path.sep).join('/'));
  return {
    skill: loaded,
    llms: page('llms.txt'),
    playbook: page('ai/playbook.md'),
    architecture: page('guide/architecture.md'),
    otherPages: pages(readBefore)
      .filter((file) => !known.has(file))
      .toSorted((a, b) => a.localeCompare(b)),
    pagesInRun: pages(readAll).length,
    wrote: firstWrite !== -1,
    stepsBeforeWrite: before.filter((step) => step.label !== 'said').length,
    evidence: before
      .filter((step) => step.label !== 'said')
      .slice(0, 12)
      .map((step) => step.label),
  };
}
