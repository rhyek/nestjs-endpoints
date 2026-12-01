// Just enough of a TypeScript reader for the rubric: comments taken out, brackets matched past
// strings, and the properties of an object literal read at its top level. The rubric reads code
// written the way the docs show it; what it can't read it reports rather than guesses.

/** The text with comments blanked out, strings left as they are, and every offset kept. */
export function stripComments(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const next = text[i + 1];
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') {
        out += ' ';
        i++;
      }
      out += text[i] ?? '';
    } else if (c === '/' && next === '*') {
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        out += text[i] === '\n' ? '\n' : ' ';
        i++;
      }
      out += '  ';
      i++;
    } else if (c === "'" || c === '"' || c === '`') {
      const end = stringEnd(text, i);
      out += text.slice(i, end + 1);
      i = end;
    } else {
      out += c;
    }
  }
  return out;
}

/** The offset of the quote that closes the string opened at `start`. */
function stringEnd(text: string, start: number): number {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === quote) {
      return i;
    } else if (quote === '`' && text[i] === '$' && text[i + 1] === '{') {
      i = closing(text, i + 1);
    }
  }
  return text.length - 1;
}

const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

/** The offset of the bracket that closes the one at `open`. */
export function closing(text: string, open: number): number {
  const stack: string[] = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (c === "'" || c === '"' || c === '`') {
      i = stringEnd(text, i);
    } else if (PAIRS[c]) {
      stack.push(PAIRS[c]);
    } else if (c === stack.at(-1)) {
      stack.pop();
      if (stack.length === 0) {
        return i;
      }
    }
  }
  return text.length - 1;
}

/** What is inside the brackets that open at `open`, without them. */
export function inside(text: string, open: number): string {
  return text.slice(open + 1, closing(text, open));
}

/** The first argument of the first `callee(` call, or `null`. */
export function callArgs(text: string, callee: RegExp): string | null {
  const match = new RegExp(`${callee.source}\\s*\\(`).exec(text);
  return match ? inside(text, match.index + match[0].length - 1) : null;
}

/** The parts of a list or an object's body split at its top-level commas. */
export function topLevel(body: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === "'" || c === '"' || c === '`') {
      i = stringEnd(body, i);
    } else if (PAIRS[c]) {
      i = closing(body, i);
    } else if (c === ',') {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/**
 * The properties of an object literal's body, by name: `key: value`, a shorthand `key`, or a
 * method `key() {…}`. A spread is kept under `...`.
 */
export function properties(body: string): Map<string, string> {
  const props = new Map<string, string>();
  for (const part of topLevel(body)) {
    const match = /^(?:async\s+)?['"]?([\w$-]+)['"]?\s*(:|\(|$)/.exec(part);
    if (part.startsWith('...')) {
      props.set(`...${props.size}`, part.slice(3));
    } else if (match) {
      props.set(match[1]!, match[2] === ':' ? part.slice(match[0].length).trim() : part);
    }
  }
  return props;
}

/** The body of the object literal `value` is, or `null` when it is something else. */
export function objectBody(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const text = value.trim();
  if (text.startsWith('{')) {
    return inside(text, 0);
  }
  // z.object({ … }), z.strictObject({ … }), and a chain on it
  const call = /^z\s*\.\s*(?:object|strictObject|looseObject)\s*\(\s*\{/.exec(text);
  return call ? inside(text, call[0].length - 1) : null;
}

/** The value a `const name = …` declares in the text, up to the end of its statement. */
export function constValue(text: string, name: string): string | null {
  const match = new RegExp(`(?:const|let|var)\\s+${name}\\b[^=]*=\\s*`).exec(text);
  if (!match) {
    return null;
  }
  const start = match.index + match[0].length;
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (c === "'" || c === '"' || c === '`') {
      i = stringEnd(text, i);
    } else if (PAIRS[c]) {
      i = closing(text, i);
    } else if (
      c === ';' ||
      (c === '\n' &&
        !/[.,(=+\-*/?:|&]\s*$/.test(text.slice(start, i)) &&
        !/^\s*[.?]/.test(text.slice(i + 1)))
    ) {
      return text.slice(start, i).trim();
    }
  }
  return text.slice(start).trim();
}

/** An import of the file: what it binds, and from where. */
export interface Import {
  default?: string;
  named: Map<string, string>;
  from: string;
}

export function importsOf(text: string): Import[] {
  const out: Import[] = [];
  for (const match of text.matchAll(/import\s+(type\s+)?([^'";]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const clause = match[2]!.trim();
    const named = new Map<string, string>();
    const braces = /\{([^}]*)\}/.exec(clause);
    for (const one of braces ? braces[1]!.split(',') : []) {
      const [name, alias] = one
        .replace(/^\s*type\s+/, '')
        .trim()
        .split(/\s+as\s+/);
      if (name) {
        named.set(alias ?? name, name);
      }
    }
    const def = /^([\w$]+)/.exec(clause.replace(/^\*\s+as\s+/, ''))?.[1];
    out.push({
      default: clause.startsWith('{') || clause.startsWith('*') ? undefined : def,
      named,
      from: match[3]!,
    });
  }
  for (const match of text.matchAll(/import\s+['"]([^'"]+)['"]/g)) {
    out.push({ named: new Map(), from: match[1]! });
  }
  return out;
}

/** The relative import specifiers of a file, from `import` and `export … from`. */
export function relativeSpecifiers(text: string): string[] {
  const specs = [
    ...text.matchAll(/(?:import|export)\s[^'";]*?from\s+['"](\.{1,2}\/[^'"]*)['"]/g),
    ...text.matchAll(/import\s+['"](\.{1,2}\/[^'"]*)['"]/g),
    ...text.matchAll(/import\(\s*['"](\.{1,2}\/[^'"]*)['"]\s*\)/g),
  ];
  return specs.map((match) => match[1]!);
}
